package main

import (
	"fmt"
	"strings"

	"golang.org/x/mod/sumdb/tlog"
)

func leafData(i int64) []byte {
	if i == 0 {
		return []byte{}
	}
	return fmt.Appendf(nil, "leaf %d %s", i, strings.Repeat("x", int(i%50)))
}

// memTree is a real tree in memory.
type memTree struct{ hashes []tlog.Hash }

func (m *memTree) ReadHashes(indexes []int64) ([]tlog.Hash, error) {
	out := make([]tlog.Hash, len(indexes))
	for i, x := range indexes {
		out[i] = m.hashes[x]
	}
	return out, nil
}

func (m *memTree) append(n int64, data []byte) {
	m.hashes = append(m.hashes, must(tlog.StoredHashes(n, data, m))...)
}

// indexHashes gives each index its own hash, so one wrong index changes the result. Its hashes make no real tree,
// thus it shows which hashes a builder reads, and not that a proof verifies.
var indexHashes = tlog.HashReaderFunc(func(indexes []int64) ([]tlog.Hash, error) {
	out := make([]tlog.Hash, len(indexes))
	for i, x := range indexes {
		out[i] = tlog.RecordHash(fmt.Appendf(nil, "stored %d", x))
	}
	return out, nil
})

// oneLeafTree is a real tree of any size: each leaf is the same, except one. On the path of that leaf, the two children
// of each node differ, so a check that takes the wrong side fails at each level.
type oneLeafTree struct {
	special int64
	level   []tlog.Hash
}

func newOneLeafTree(special int64) *oneLeafTree {
	level := []tlog.Hash{tlog.RecordHash([]byte("each other leaf"))}
	for l := range 62 {
		level = append(level, tlog.NodeHash(level[l], level[l]))
	}
	return &oneLeafTree{special, level}
}

func (t *oneLeafTree) hash(level int, n int64) tlog.Hash {
	switch {
	case t.special>>level != n:
		return t.level[level]
	case level == 0:
		return tlog.RecordHash([]byte("the special leaf"))
	}
	return tlog.NodeHash(t.hash(level-1, 2*n), t.hash(level-1, 2*n+1))
}

func (t *oneLeafTree) ReadHashes(indexes []int64) ([]tlog.Hash, error) {
	out := make([]tlog.Hash, len(indexes))
	for i, x := range indexes {
		out[i] = t.hash(tlog.SplitStoredHashIndex(x))
	}
	return out, nil
}
