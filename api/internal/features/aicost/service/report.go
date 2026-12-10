package service

import (
	"cmp"
	"context"
	"math/big"
	"slices"
	"time"

	"github.com/google/uuid"

	"github.com/cog-forge/rolecue/api/internal/features/aicost/domain"
	"github.com/cog-forge/rolecue/api/pkg/apperror"
)

// ReportRepository is what the report reads.
type ReportRepository interface {
	Usage(ctx context.Context, q domain.Query, limit int32) ([]domain.UsageCall, error)
	UsageMeters(ctx context.Context, q domain.Query) ([]domain.UsageMeter, error)
	HasUsageBy(ctx context.Context, at time.Time) (bool, error)
	FXInForce(ctx context.Context, at time.Time) (*domain.CurrentFX, error)
	Reconciliations(ctx context.Context) ([]domain.Reconciliation, error)
	CurrentThreshold(ctx context.Context) (*string, error)
}

// Filter selects the calls of a report; To is exclusive.
type Filter = domain.Query

const (
	// ponytail: a range is aggregated in memory so every view agrees; push it into SQL past this many calls.
	maxReportRows = 200_000
	maxExportRows = 50_000
	// pendingFor is how long a sent call may still be answered; deferredFor is the same for a call a job
	// finishes later.
	pendingFor  = 15 * time.Minute
	deferredFor = 24 * time.Hour
)

// Report answers the Admin's questions about spend.
type Report struct {
	repo        ReportRepository
	alerts      *Alerts
	environment string
	now         func() time.Time
}

func NewReport(repo ReportRepository, alerts *Alerts, environment string) *Report {
	return &Report{repo: repo, alerts: alerts, environment: environment, now: time.Now}
}

// WithClock replaces the clock, for tests.
func (r *Report) WithClock(now func() time.Time) *Report {
	r.now = now
	return r
}

func (r *Report) calls(ctx context.Context, f Filter) ([]domain.UsageCall, error) {
	calls, err := r.repo.Usage(ctx, f, maxReportRows+1)
	if err != nil {
		return nil, err
	}
	if len(calls) > maxReportRows {
		return nil, invalid("the range holds too many calls; narrow it")
	}
	return calls, nil
}

// sum adds up calls. VND stays complete only while every call that cost something had an exchange rate.
type sum struct {
	usd, vnd *big.Rat
	noRate   bool
}

func newSum() *sum { return &sum{usd: new(big.Rat), vnd: new(big.Rat)} }

func (s *sum) add(c domain.UsageCall) {
	if c.CostUSD == nil {
		return
	}
	usd := amount(*c.CostUSD)
	s.usd.Add(s.usd, usd)
	switch {
	case c.CostVND != nil:
		s.vnd.Add(s.vnd, amount(*c.CostVND))
	case usd.Sign() != 0:
		s.noRate = true
	}
}

// vndOrNil is nil when no exchange rate exists at all or a cost lacked one.
func (s *sum) vndOrNil(current *domain.CurrentFX) *string {
	if s.noRate || current == nil && s.vnd.Sign() == 0 {
		return nil
	}
	return new(money(s.vnd))
}

func (r *Report) pending(c domain.UsageCall) bool {
	age := r.now().Sub(c.SentAt)
	return c.Status == "sent" && (age < pendingFor || c.Deferred && age < deferredFor)
}

func (r *Report) unknown(c domain.UsageCall) bool {
	return c.Status == "unknown" || c.Status == "sent" && !r.pending(c)
}

func unpriced(c domain.UsageCall) bool { return c.Status == "succeeded" && c.CostUSD == nil }

func (r *Report) count(calls []domain.UsageCall) domain.Counts {
	counts := domain.Counts{Calls: len(calls)}
	for _, c := range calls {
		switch {
		case r.pending(c):
			counts.Pending++
		case r.unknown(c):
			counts.Unknown++
		case c.Status == "missing_usage":
			counts.MissingUsage++
		case unpriced(c):
			counts.Unpriced++
		}
	}
	return counts
}

// previousPeriod is the same elapsed length before the range: from a month start, the previous month's first
// days; otherwise the time just before.
func previousPeriod(from, to time.Time) (time.Time, time.Time) {
	length := to.Sub(from)
	if from.Equal(time.Date(from.Year(), from.Month(), 1, 0, 0, 0, 0, time.UTC)) {
		start := from.AddDate(0, -1, 0)
		end := start.Add(length)
		if end.After(from) {
			end = from
		}
		return start, end
	}
	return from.Add(-length), from
}

// Summary is the overview of the filtered range.
func (r *Report) Summary(ctx context.Context, f Filter) (domain.CostSummary, error) {
	calls, err := r.calls(ctx, f)
	if err != nil {
		return domain.CostSummary{}, err
	}
	fx, err := r.repo.FXInForce(ctx, r.now())
	if err != nil {
		return domain.CostSummary{}, err
	}
	total, rates, byTask := newSum(), map[string]bool{}, map[string]*big.Rat{}
	for _, c := range calls {
		total.add(c)
		if c.CostUSD != nil && c.VNDPerUSD != "" {
			rates[c.VNDPerUSD] = true
		}
		addTo(byTask, c.Task, c)
	}
	previous := f
	previous.From, previous.To = previousPeriod(f.From, f.To)
	before, err := r.calls(ctx, previous)
	if err != nil {
		return domain.CostSummary{}, err
	}
	hasData, err := r.repo.HasUsageBy(ctx, previous.From)
	if err != nil {
		return domain.CostSummary{}, err
	}
	beforeTotal := newSum()
	for _, c := range before {
		beforeTotal.add(c)
		addTo(byTask, c.Task, domain.UsageCall{CallItem: domain.CallItem{CostUSD: negated(c.CostUSD)}})
	}
	reconciled, err := r.reconciled(ctx, f, calls, fx)
	if err != nil {
		return domain.CostSummary{}, err
	}
	return domain.CostSummary{
		Environment: r.environment, From: f.From, To: f.To, GeneratedAt: r.now().UTC(),
		TotalUSD: money(total.usd), TotalVND: total.vndOrNil(fx), Counts: r.count(calls), FX: fx, MixedFX: len(rates) > 1,
		Previous:  domain.Previous{From: previous.From, To: previous.To, TotalUSD: money(beforeTotal.usd), HasData: hasData},
		TopDriver: topDriver(byTask), Reconciled: reconciled,
	}, nil
}

func addTo(sums map[string]*big.Rat, key string, c domain.UsageCall) {
	if c.CostUSD == nil {
		return
	}
	if sums[key] == nil {
		sums[key] = new(big.Rat)
	}
	sums[key].Add(sums[key], amount(*c.CostUSD))
}

func negated(v *string) *string {
	if v == nil {
		return nil
	}
	return new(money(new(big.Rat).Neg(amount(*v))))
}

// topDriver is the task whose spend grew the most over the previous period.
func topDriver(delta map[string]*big.Rat) *domain.Driver {
	var best string
	var most *big.Rat
	for key, d := range delta {
		if d.Sign() > 0 && (most == nil || d.Cmp(most) > 0 || d.Cmp(most) == 0 && key < best) {
			best, most = key, d
		}
	}
	if most == nil {
		return nil
	}
	return &domain.Driver{Kind: "task", Key: best, DeltaUSD: money(most)}
}

func day(t time.Time) time.Time {
	y, m, d := t.UTC().Date()
	return time.Date(y, m, d, 0, 0, 0, 0, time.UTC)
}

// covers reports whether an environment-only record of the provider includes the day.
func covers(records []domain.Reconciliation, provider string, at time.Time) bool {
	d := day(at)
	return slices.ContainsFunc(records, func(rec domain.Reconciliation) bool {
		return rec.EnvironmentOnly && rec.Provider == provider && !d.Before(day(rec.PeriodStart)) && !d.After(day(rec.PeriodEnd))
	})
}

// reconciled is the billed amount of the range, only when every provider that cost something has records for
// this environment alone covering every day of it.
func (r *Report) reconciled(ctx context.Context, f Filter, calls []domain.UsageCall, fx *domain.CurrentFX) (*domain.Amount, error) {
	providers := map[string]bool{}
	for _, c := range calls {
		if c.CostUSD != nil && amount(*c.CostUSD).Sign() != 0 {
			providers[c.Provider] = true
		}
	}
	// A reconciled total cannot be narrowed to a model, task or interview: a bill does not split that way.
	if len(providers) == 0 || f.Model != "" || f.Task != "" || f.InterviewID != uuid.Nil {
		return nil, nil
	}
	all, err := r.repo.Reconciliations(ctx)
	if err != nil {
		return nil, err
	}
	first, last := day(f.From), day(f.To.Add(-time.Nanosecond))
	var inside []domain.Reconciliation
	for _, rec := range all {
		if rec.EnvironmentOnly && providers[rec.Provider] && !day(rec.PeriodStart).Before(first) && !day(rec.PeriodEnd).After(last) {
			inside = append(inside, rec)
		}
	}
	for provider := range providers {
		for d := first; !d.After(last); d = d.AddDate(0, 0, 1) {
			if !covers(inside, provider, d) {
				return nil, nil
			}
		}
	}
	usd, vnd, haveVND := new(big.Rat), new(big.Rat), true
	for _, rec := range inside {
		billed, rate := amount(rec.Amount), (*big.Rat)(nil)
		switch {
		case rec.VNDPerUSD != nil:
			rate = amount(*rec.VNDPerUSD)
		case fx != nil:
			rate = amount(fx.VNDPerUSD)
		}
		if rec.Currency == "VND" {
			vnd.Add(vnd, billed)
			usd.Add(usd, new(big.Rat).Quo(billed, rate)) // a VND record always carries its rate
			continue
		}
		usd.Add(usd, billed)
		if rate == nil {
			haveVND = false
			continue
		}
		vnd.Add(vnd, new(big.Rat).Mul(billed, rate))
	}
	result := &domain.Amount{USD: money(usd)}
	if haveVND {
		result.VND = new(money(vnd))
	}
	return result, nil
}

func groupKey(c domain.UsageCall, groupBy string) string {
	switch groupBy {
	case "task":
		return c.Task
	case "model":
		return c.Model
	case "interview":
		if c.InterviewID == nil {
			return ""
		}
		return c.InterviewID.String()
	default:
		return c.Provider
	}
}

// Series is the spend per UTC day or Monday-started week, split by provider, task or model.
func (r *Report) Series(ctx context.Context, f Filter, bucket, groupBy string) ([]domain.Bucket, error) {
	if bucket != "day" && bucket != "week" {
		return nil, invalid("bucket must be day or week")
	}
	if groupBy != "provider" && groupBy != "task" && groupBy != "model" {
		return nil, invalid("group_by must be provider, task or model")
	}
	calls, err := r.calls(ctx, f)
	if err != nil {
		return nil, err
	}
	fx, err := r.repo.FXInForce(ctx, r.now())
	if err != nil {
		return nil, err
	}
	startOf, step := day, 1
	if bucket == "week" {
		startOf, step = func(t time.Time) time.Time { d := day(t); return d.AddDate(0, 0, -(int(d.Weekday())+6)%7) }, 7
	}
	totals, groups := map[time.Time]*sum{}, map[time.Time]map[string]*big.Rat{}
	for _, c := range calls {
		start := startOf(c.SentAt)
		if totals[start] == nil {
			totals[start], groups[start] = newSum(), map[string]*big.Rat{}
		}
		totals[start].add(c)
		addTo(groups[start], groupKey(c, groupBy), c)
	}
	var series []domain.Bucket
	for start := startOf(f.From); start.Before(f.To); start = start.AddDate(0, 0, step) {
		total := cmp.Or(totals[start], newSum())
		b := domain.Bucket{Start: start, TotalUSD: money(total.usd), TotalVND: total.vndOrNil(fx), Groups: []domain.GroupSpend{}}
		for key, usd := range groups[start] {
			b.Groups = append(b.Groups, domain.GroupSpend{Key: key, USD: money(usd)})
		}
		slices.SortFunc(b.Groups, func(a, b domain.GroupSpend) int { return cmp.Compare(a.Key, b.Key) })
		series = append(series, b)
	}
	return series, nil
}

type group struct {
	sum               *sum
	calls             map[uuid.UUID]bool
	quantity          *big.Rat
	unknown, unpriced int
}

// Breakdown totals the range by provider, model, task, interview or meter, largest first.
func (r *Report) Breakdown(ctx context.Context, f Filter, groupBy string) ([]domain.Group, error) {
	if !slices.Contains([]string{"provider", "model", "task", "interview", "meter"}, groupBy) {
		return nil, invalid("group_by must be provider, model, task, interview or meter")
	}
	calls, err := r.calls(ctx, f)
	if err != nil {
		return nil, err
	}
	fx, err := r.repo.FXInForce(ctx, r.now())
	if err != nil {
		return nil, err
	}
	groups := map[string]*group{}
	at := func(key string) *group {
		if groups[key] == nil {
			groups[key] = &group{sum: newSum(), calls: map[uuid.UUID]bool{}, quantity: new(big.Rat)}
		}
		return groups[key]
	}
	if groupBy == "meter" {
		meters, err := r.repo.UsageMeters(ctx, f)
		if err != nil {
			return nil, err
		}
		byID := make(map[uuid.UUID]domain.UsageCall, len(calls))
		for _, c := range calls {
			byID[c.ID] = c
		}
		for _, m := range meters {
			call, g := byID[m.CallID], at(m.Meter)
			g.calls[m.CallID] = true
			g.quantity.Add(g.quantity, amount(m.Quantity))
			line := call
			line.CostUSD, line.CostVND = m.CostUSD, nil
			if m.CostUSD == nil {
				g.unpriced++
			} else if call.VNDPerUSD != "" {
				line.CostVND = new(money(new(big.Rat).Mul(amount(*m.CostUSD), amount(call.VNDPerUSD))))
			}
			g.sum.add(line)
		}
	} else {
		for _, c := range calls {
			g := at(groupKey(c, groupBy))
			g.calls[c.ID] = true
			g.sum.add(c)
			if r.unknown(c) || c.Status == "missing_usage" {
				g.unknown++
			}
			if unpriced(c) {
				g.unpriced++
			}
		}
	}
	rows := make([]domain.Group, 0, len(groups))
	for key, g := range groups {
		row := domain.Group{Key: key, Calls: len(g.calls), USD: money(g.sum.usd), VND: g.sum.vndOrNil(fx), Unknown: g.unknown, Unpriced: g.unpriced}
		if groupBy == "meter" {
			row.Meter, row.Quantity = new(key), new(g.quantity.FloatString(3))
		}
		rows = append(rows, row)
	}
	slices.SortFunc(rows, func(a, b domain.Group) int {
		return cmp.Or(amount(b.USD).Cmp(amount(a.USD)), cmp.Compare(a.Key, b.Key))
	})
	return rows, nil
}

// Calls pages through the attempts of the range, newest first.
func (r *Report) Calls(ctx context.Context, f Filter, page, pageSize int) (domain.CallPage, error) {
	if page < 1 || pageSize < 1 || pageSize > 200 {
		return domain.CallPage{}, invalid("page starts at 1 and page_size is 1 to 200")
	}
	calls, err := r.calls(ctx, f)
	if err != nil {
		return domain.CallPage{}, err
	}
	result := domain.CallPage{Items: []domain.CallItem{}, Total: len(calls), Page: page, PageSize: pageSize}
	if from := (page - 1) * pageSize; from >= 0 && from < len(calls) {
		for _, c := range calls[from:min(from+pageSize, len(calls))] {
			result.Items = append(result.Items, c.CallItem)
		}
	}
	return result, nil
}

// endOfTime bounds a lookup that is not limited by date.
var endOfTime = time.Date(9999, 1, 1, 0, 0, 0, 0, time.UTC)

// Call is one attempt with its meters.
func (r *Report) Call(ctx context.Context, id uuid.UUID) (domain.CallDetail, error) {
	notFound := apperror.New(apperror.CodeAICallNotFound, "that AI call does not exist")
	if id == uuid.Nil {
		return domain.CallDetail{}, notFound
	}
	q := domain.Query{To: endOfTime, ID: id}
	calls, err := r.repo.Usage(ctx, q, 1)
	if err != nil {
		return domain.CallDetail{}, err
	}
	if len(calls) == 0 {
		return domain.CallDetail{}, notFound
	}
	meters, err := r.repo.UsageMeters(ctx, q)
	if err != nil {
		return domain.CallDetail{}, err
	}
	detail := domain.CallDetail{CallItem: calls[0].CallItem, ProviderRequestID: calls[0].ProviderRequestID, Meters: []domain.MeterLine{}}
	for _, m := range meters {
		detail.Meters = append(detail.Meters, m.MeterLine)
	}
	return detail, nil
}

// Export is every call of the range for a CSV, marked reconciled where this environment's bill covers it.
func (r *Report) Export(ctx context.Context, f Filter) ([]domain.ExportRow, error) {
	calls, err := r.calls(ctx, f)
	if err != nil {
		return nil, err
	}
	if len(calls) > maxExportRows {
		return nil, invalid("the range holds more than 50000 calls; narrow it")
	}
	records, err := r.repo.Reconciliations(ctx)
	if err != nil {
		return nil, err
	}
	rows := make([]domain.ExportRow, 0, len(calls))
	for _, c := range calls {
		row := domain.ExportRow{CallItem: c.CallItem, VNDPerUSD: c.VNDPerUSD, FXSource: c.FXSource, Basis: "estimated"}
		if covers(records, c.Provider, c.SentAt) {
			row.Basis = "reconciled"
		}
		rows = append(rows, row)
	}
	return rows, nil
}

// Forecast projects this month from today's spend, with VND at the current rate.
func (r *Report) Forecast(ctx context.Context) (domain.Forecast, error) {
	now := r.now().UTC()
	month := time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, time.UTC)
	calls, err := r.calls(ctx, Filter{From: month, To: month.AddDate(0, 1, 0)})
	if err != nil {
		return domain.Forecast{}, err
	}
	in := ForecastInput{Now: now}
	monthTotal, todayTotal := newSum(), newSum()
	for _, c := range calls {
		monthTotal.add(c)
		if c.SentAt.Before(day(now)) {
			continue
		}
		todayTotal.add(c)
		if r.unknown(c) || c.Status == "missing_usage" {
			in.UnknownToday++
		}
		if unpriced(c) {
			in.UnpricedToday++
		}
	}
	in.MonthTotal, in.TodayTotal = money(monthTotal.usd), money(todayTotal.usd)
	if in.Threshold, err = r.repo.CurrentThreshold(ctx); err != nil {
		return domain.Forecast{}, err
	}
	forecast := Forecast(in)
	fx, err := r.repo.FXInForce(ctx, now)
	if err != nil || fx == nil {
		return forecast, err
	}
	rate := amount(fx.VNDPerUSD)
	vnd := func(usd *string) *string {
		if usd == nil {
			return nil
		}
		return new(money(new(big.Rat).Mul(amount(*usd), rate)))
	}
	forecast.MonthTotalVND, forecast.TodayVND = vnd(&forecast.MonthTotalUSD), vnd(&forecast.TodayUSD)
	forecast.DailyRateVND, forecast.MonthEndVND = vnd(&forecast.DailyRateUSD), vnd(forecast.MonthEndUSD)
	forecast.ThresholdVND = vnd(forecast.ThresholdUSD)
	return forecast, nil
}

// ThresholdVND adds the threshold's equivalent at the exchange rate in force.
func (r *Report) ThresholdVND(ctx context.Context, t domain.Threshold) (domain.Threshold, error) {
	fx, err := r.repo.FXInForce(ctx, r.now())
	if err != nil || fx == nil || t.USD == nil {
		return t, err
	}
	t.VND = new(money(new(big.Rat).Mul(amount(*t.USD), amount(fx.VNDPerUSD))))
	return t, nil
}
