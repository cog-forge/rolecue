package questiontext

import (
	"encoding/binary"

	"github.com/google/uuid"
)

// MinHash locality-sensitive hashing for near-duplicate candidate search (spec/SPEC-question-bank-v2.md §5.4).
//
// A question's token set is reduced to 64 MinHash values, split into 16 bands of 4. Two questions with Jaccard
// similarity s share at least one band with probability 1-(1-s^4)^16: about 0.98 at s=0.70 (the near-duplicate
// threshold) and about 0.12 at s=0.30. LSH only narrows the search; the exact Jaccard check in NearDuplicate
// still decides, so it can miss a pair but never invent one.
const (
	LSHPermutations = 64
	LSHBands        = 16
	LSHRowsPerBand  = LSHPermutations / LSHBands
	// LSHMinTokens is the smallest token set that uses LSH; shorter questions are compared by set equality.
	LSHMinTokens = MinSharedTokens
)

const (
	fnvOffset = 14695981039346656037
	fnvPrime  = 1099511628211
)

func fnv64(s string) uint64 {
	h := uint64(fnvOffset)
	for i := 0; i < len(s); i++ {
		h ^= uint64(s[i])
		h *= fnvPrime
	}
	return h
}

// splitmix64 is a fast, well-mixed 64-bit bijection used to derive the permutation family.
func splitmix64(x uint64) uint64 {
	x += 0x9e3779b97f4a7c15
	x = (x ^ (x >> 30)) * 0xbf58476d1ce4e5b9
	x = (x ^ (x >> 27)) * 0x94d049bb133111eb
	return x ^ (x >> 31)
}

var lshSeeds = func() [LSHPermutations]uint64 {
	var s [LSHPermutations]uint64
	x := uint64(0x5143_4232) // "QCB2": fixed, so signatures are stable across processes and releases
	for i := range s {
		x = splitmix64(x)
		s[i] = x
	}
	return s
}()

// Signature returns the 64 MinHash values of a token set.
func Signature(tokens []string) [LSHPermutations]uint64 {
	var sig [LSHPermutations]uint64
	for i := range sig {
		sig[i] = ^uint64(0)
	}
	for _, t := range tokens {
		h := fnv64(t)
		for k := 0; k < LSHPermutations; k++ {
			if v := splitmix64(h ^ lshSeeds[k]); v < sig[k] {
				sig[k] = v
			}
		}
	}
	return sig
}

// LSHBuckets returns the 16 band buckets of a token set, scoped to one owner (the owner id is mixed into
// every value, so a single global index never mixes two owners' questions). It returns nil for sets too
// small for LSH.
func LSHBuckets(owner uuid.UUID, tokens []string) []int64 {
	if len(tokens) < LSHMinTokens {
		return nil
	}
	sig := Signature(tokens)
	base := fnv64(string(owner[:]))
	out := make([]int64, LSHBands)
	var buf [8]byte
	for b := 0; b < LSHBands; b++ {
		h := splitmix64(base ^ uint64(b+1))
		for r := 0; r < LSHRowsPerBand; r++ {
			binary.LittleEndian.PutUint64(buf[:], sig[b*LSHRowsPerBand+r])
			h = splitmix64(h ^ fnv64(string(buf[:])))
		}
		out[b] = int64(h)
	}
	return out
}
