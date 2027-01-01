# Changelog

What changed for people who use RoleCue. The newest entry is first. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## Unreleased

### Added

- **Save, share and practise a job.** Keep jobs in "Saved jobs" (in this browser), see which ones you opened, share a link, find
  more jobs with the same skill or company, and turn a job description into a mock interview with one click.
- **The job description beside its requirements.** Role Profile marks what was found in the text, or shows the original PDF, and
  pointing at a requirement lights up its proof.
- **Choose what to focus on.** Pick skills such as Java or Go when you review a Role Profile, and the roadmap gives them more room.
- **Any period you like** for practice progress, usage and interview history.
- **More ways to find an avatar:** search by creator, filter by price or by what you do not have yet, and sort by popularity or name.
- **You walk into the interview.** You open the door, the interviewer looks up and greets you, and you take your seat. Skip it at any
  time.
- **Fix what was misheard.** Correct your answer in place and send it, without recording it again. In recruitment the recruiter
  sees that an answer was edited, and what was heard.
- **A new landing page, in English and Vietnamese.** Dive with Cue through one practice session, scroll the interview room's door
  open, change the room by dragging, hear three candidates answer one question, and tear a stub off the ticket. On a phone it
  loads a lighter film, and with less motion on your device it shows a still picture instead.
- **Cue, the RoleCue whale.** It greets you at sign-in, points at your next step, waits while a report is graded, and
  celebrates a score that beats your earlier ones.
- **A way on from every practice report.** The report now has a button for the topic to practise next.
- **How many jobs match**, beside the filters of the Job Board.
- **The practice goal in Vietnamese.** The card was only in English.
- **Who posted a job.** A posting on the Job Board names the recruiter behind it.
- **The transaction ID** on every row of your coin history, ready to copy.
- **What the AI checks** when an administrator reviews a posting: it names the Job Posting Policy and links to it before the review
  runs.
- **Terms of Service and Privacy Policy, version 1.0.** Each page shows its version, the date it takes effect and a table of
  contents.
- **Consent to recording.** Before a recruitment interview you tick three boxes: the recording, scoring by AI, and the analysis of
  the recording. Without them the interview does not start and nothing is recorded.
- **One list of places** for job postings and the Job Board filter: provinces and cities of Vietnam, remote work, or another place.
- **An early stop for each job posting.** The recruiter sets how many weak answers in a row end the interview, or turns it off.
- **AI reads a job posting before it is saved** and points out where it differs from the job description. The recruiter decides what
  to change.

### Changed

- **A job posting may show how to contact the company.** The Job Posting Policy, version 1.1, no longer bans an email address, a phone
  number or a link. The rules after it moved up one number, and earlier decisions were renumbered with them.
- **The menu stays on screen** while you read Pricing, Privacy, Terms and the Job Posting Policy, and it now links to the policy too.
- **Selling an avatar asks for real text.** A title or description made of symbols or one repeated letter is refused, and
  you choose the price yourself. The rights declaration is gone.
- **An avatar no longer has a personality.** The text never changed how an interview went, so it is gone from creating an avatar, from
  selling one and from every page that showed it.
- **The interviewer repeats itself less**, with more short lines between your answer and the next question.
- **Interview History** is grouped by time, names a role once, colours practice and recruitment, and shows when time ran out or
  someone left early.
- **Testing the microphone takes one click.** The speech test starts by itself after you allow the microphone.
- **Job Board** cards show the salary, the skills and how new a job is. Currency and salary are one choice.
- **Role Profiles** are cards with the next step on each.
- **Every avatar says where it stands on the Marketplace:** for sale, listed or bought.
- **My Applications** filters by status with one row of chips.
- **The landing page** keeps its headline clear of the picture.
- **The interview room** fills the window, with one bar and one main button. Asking again, an explanation and "I don't know" are
  under `?`, everything else under `...`.
- **Both rooms are brighter**, and the interviewer moves like a person: gestures while speaking, leans in to listen, takes notes.
- **New look for the workspace:** a white page, pastel blue accents, rounder shapes and friendlier headings, in light and dark.
- **A calmer sidebar.** Page names are easy to read, group names step back, and colour marks only the page you are on.
- **Fewer words.** Sentences that repeated a title or described what was already on screen are gone. Prices, deadlines, limits
  and privacy notes stay.
- **Toasts** have a short title, one line, Cue, and a bar that shows the time left.
- **Practice reports** open with your score and the feedback. The comparison with earlier sessions comes after them.
- **Practice goal:** four figures and at most three next steps. The detailed scores and charts are folded below.
- **Job Board:** results follow your typing, and the sort order sits apart from the filters.
- **Salaries name their currency**, US dollars or Vietnamese dong, on the Job Board, in job postings and in moderation. The amounts
  themselves are not converted.
- **Dates look the same on every page** in each language.
- **Lists and tables** use larger text, and a click anywhere on a row opens it.
- **Questions on the landing page** are a chat with Cue: five questions in place of six, with the live practice price.
- **One filter bar for every list.** Search first, then the filters, then how many results there are and the order. Lists follow
  your typing, and a filter in use turns into a chip you can take off with one click.
- **One step bar** for role profiles, interview setup, job postings, avatars and sign-up. A finished step takes you back to it.
- **Role Profile:** each skill takes one line, with its level written out instead of "Saved target".
- **Coin history:** one "Type" list replaces the tabs, and it leaves out types that would show the same rows twice.
- **Recruiter dashboard:** what needs your attention comes first, before the figures and charts.
- **Opening the app:** the sidebar and header are there at once while your account is checked.
- **Motion** uses three speeds and one curve everywhere. A title moves from its row to the page it opens, and a practice score
  counts up the first time you see it. Nothing moves if your device asks for less motion.
- **AI costs (administrators):** provider, model and task are picked from a list, and VND is off until there is an exchange rate.
- **Profile:** company name and website share a row.

### Removed

- **The feature carousel, the practice wheel and their stock photos** on the landing page. Pictures of the app took their place.
- **"Refresh status"** on a Role Profile. The page updates by itself when the analysis is done.

### Fixed

- An interview that ended early is no longer called complete on the application page.
- The setup of a practice interview ticks off the interviewer step only when an interviewer, a voice and a room are chosen.
- An early stop is explained without a fixed "three answers", because each job posting can set its own number.
- Seniority levels and the employment type have one name each on every page, in Vietnamese and in English.
- Browser tabs of the sign-in pages showed "RoleCue" twice.
- The progress chart on the dashboard broke into loose dots when a session had no complete score.
- Red buttons were hard to read in dark mode.
- White cards look like cards: their shadow can be seen, in dark mode too, and avatar cards, error messages, loading screens and
  the option you picked have one as well.
