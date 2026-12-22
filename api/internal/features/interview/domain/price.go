package domain

// PracticePrice is what a practice session that the signed-in Candidate starts now would cost them, in coins:
// their own price when an Admin set one, otherwise the price in the business settings. It is the amount
// POST /interviews debits, so the setup screen shows what will be charged rather than the public price.
type PracticePrice struct {
	PracticeCoins int32 `json:"practice_coins" example:"5"`
}
