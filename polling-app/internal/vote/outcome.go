package vote

// Kind is the sort of result a closed question has.
type Kind string

const (
	Winner Kind = "winner" // one option is ahead, by one vote or more
	Tie    Kind = "tie"    // several options share the highest count exactly
	NoVote Kind = "none"   // nobody voted
)

// Outcome is the result of a closed question (WR12).
//
// The text between backquotes after each field is a struct tag: a note that other packages can
// read. encoding/json uses it for the name of the field in JSON, both in the database and,
// later, in what the MC's page receives.
type Outcome struct {
	Kind Kind `json:"kind"`
	// Leaders holds the indexes of the options with the highest count, in the order of the
	// options: exactly one for a Winner, two or more for a Tie, none for NoVote. It is never
	// nil, so that it is written as [] in JSON and not as null.
	Leaders []int `json:"leaders"`
}

// Decide turns the counts of a question, one per option, into its outcome.
//
// There is no margin: 51 against 50 is a winner. Only equal counts at the top make a tie, and
// the options that are behind do not matter.
func Decide(counts []int) Outcome {
	best := 0
	for _, c := range counts {
		if c > best {
			best = c
		}
	}
	if best == 0 {
		return Outcome{Kind: NoVote, Leaders: []int{}}
	}

	leaders := []int{}
	for i, c := range counts {
		if c == best {
			leaders = append(leaders, i)
		}
	}
	if len(leaders) == 1 {
		return Outcome{Kind: Winner, Leaders: leaders}
	}
	return Outcome{Kind: Tie, Leaders: leaders}
}
