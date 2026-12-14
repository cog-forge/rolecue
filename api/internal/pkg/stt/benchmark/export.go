package benchmark

// Score aligns hypothesis to reference with the same normalization as the KAN-390 report, for tools
// outside this package (the KAN-417 voice benchmark).
func Score(reference, hypothesis string) WordCounts {
	counts, _ := align(words(reference), words(hypothesis))
	return counts
}

// WER is the word error rate in percent; zero when the reference is empty.
func (c WordCounts) WER() float64 {
	if c.Reference == 0 {
		return 0
	}
	return c.wer()
}
