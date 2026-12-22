package main

import (
	"bytes"
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"io"
	"math/rand/v2"
	"slices"
	"strings"

	"filippo.io/torchwood"
	"github.com/transparency-dev/formats/proof"
	"golang.org/x/mod/sumdb/note"
	"golang.org/x/mod/sumdb/tlog"
)

const (
	origin     = "example.com/log"
	treeSize   = 2048
	maxInteger = 1<<53 - 1
	// The largest tree whose stored-hash indexes are all at most maxInteger.
	maxBuilt = 1<<52 + 1
)

type inclusion struct {
	Size  int64       `json:"size"`
	Index int64       `json:"index"`
	Leaf  *tlog.Hash  `json:"leaf,omitempty"`
	Root  *tlog.Hash  `json:"root,omitempty"`
	Proof []tlog.Hash `json:"proof"`
}

type consistency struct {
	OldSize int64       `json:"oldSize"`
	NewSize int64       `json:"newSize"`
	OldRoot *tlog.Hash  `json:"oldRoot,omitempty"`
	NewRoot *tlog.Hash  `json:"newRoot,omitempty"`
	Proof   []tlog.Hash `json:"proof"`
}

type root struct {
	Size int64     `json:"size"`
	Hash tlog.Hash `json:"hash"`
}

type noteCase struct {
	Name   string   `json:"name"`
	Note   string   `json:"note"`
	Vkeys  []string `json:"vkeys"`
	Accept bool     `json:"accept"`
}

type checkpoint struct {
	Origin     string    `json:"origin"`
	Size       int64     `json:"size"`
	Root       tlog.Hash `json:"root"`
	Extensions []string  `json:"extensions"`
	Text       string    `json:"text"`
	Note       string    `json:"note"`
}

type proofFile struct {
	Extra      *string     `json:"extra,omitempty"`
	Index      int64       `json:"index"`
	Proof      []tlog.Hash `json:"proof"`
	Checkpoint string      `json:"checkpoint"`
	Leaf       tlog.Hash   `json:"leaf"`
	Text       string      `json:"text"`
}

type tile struct {
	Level any    `json:"level"`
	Index int64  `json:"index"`
	Width int    `json:"width"`
	Path  string `json:"path"`
}

type storedLeaf struct {
	Leaf   int64       `json:"leaf"`
	Hashes []tlog.Hash `json:"hashes"`
}

type vectors struct {
	Roots         string        `json:"rootsSha256"`
	Stored        string        `json:"storedSha256"`
	Inclusion     []inclusion   `json:"inclusion"`
	Consistency   []consistency `json:"consistency"`
	BuiltRoots    []root        `json:"builtRoots"`
	BuiltLeaves   []storedLeaf  `json:"builtLeaves"`
	BuiltIncl     []inclusion   `json:"builtInclusion"`
	BuiltCons     []consistency `json:"builtConsistency"`
	CheckedIncl   []inclusion   `json:"checkedInclusion"`
	CheckedCons   []consistency `json:"checkedConsistency"`
	Seed          string        `json:"seed"`
	Vkey          string        `json:"vkey"`
	Checkpoints   []checkpoint  `json:"checkpoints"`
	Notes         []noteCase    `json:"notes"`
	ProofFiles    []proofFile   `json:"proofFiles"`
	Tiles         []tile        `json:"tiles"`
	Bundle        string        `json:"bundle"`
	BundleEntries []string      `json:"bundleEntries"`
	Policy        string        `json:"policy"`
}

func newKey(b byte) ed25519.PrivateKey { return ed25519.NewKeyFromSeed(bytes.Repeat([]byte{b}, 32)) }

func logVkey(name string, b byte) string {
	return must(note.NewEd25519VerifierKey(name, newKey(b).Public().(ed25519.PublicKey)))
}

// logSigner has the text form of a sumdb/note signer key, because the library makes one only from a random source.
func logSigner(name string, b byte) note.Signer {
	key := newKey(b)
	id := sha256.Sum256(append([]byte(name+"\n\x01"), key.Public().(ed25519.PublicKey)...))
	seed := base64.StdEncoding.EncodeToString(append([]byte{1}, key.Seed()...))
	return must(note.NewSigner(fmt.Sprintf("PRIVATE+KEY+%s+%08x+%s", name, binary.BigEndian.Uint32(id[:]), seed)))
}

func witnessVkey(name string, b byte) string {
	return must(torchwood.NewCosignatureSigner(name, newKey(b))).Verifier().String()
}

func policyText() string {
	var s strings.Builder
	fmt.Fprintf(&s, "# a comment\nlog %s https://log.example/\n\n", logVkey(origin, 3))
	for i, name := range []string{"X1", "X2", "X3", "Y1", "Y2", "Y3"} {
		fmt.Fprintf(&s, "witness %s\t%s\n", name, witnessVkey("witness.example/"+name, byte(10+i)))
	}
	s.WriteString("group X 2 X1 X2 X3\ngroup Y any Y1 Y2 Y3\n  group XY all X Y\nquorum XY\n")
	return s.String()
}

func hashList(p []tlog.Hash) []tlog.Hash { return append([]tlog.Hash{}, p...) }

func digest(hashes []tlog.Hash) string {
	h := sha256.New()
	for _, x := range hashes {
		h.Write(x[:])
	}
	return base64.StdEncoding.EncodeToString(h.Sum(nil))
}

func writeVectors(w io.Writer) error {
	v := vectors{Seed: base64.StdEncoding.EncodeToString(newKey(3).Seed()), Vkey: logVkey(origin, 3), Policy: policyText()}
	must(torchwood.ParsePolicy([]byte(v.Policy)))
	tree := &memTree{}
	roots := []tlog.Hash{}
	for n := range int64(treeSize) {
		tree.append(n, leafData(n))
		roots = append(roots, must(tlog.TreeHash(n+1, tree)))
	}
	v.Roots, v.Stored = digest(roots), digest(tree.hashes)
	v.smallProofs(tree)
	v.largeTrees()
	v.texts(tree, roots)
	v.tilesAndBundle()
	e := json.NewEncoder(w)
	e.SetIndent("", " ")
	return e.Encode(v)
}

func (v *vectors) smallProofs(tree *memTree) {
	rng := rand.New(rand.NewPCG(1, 2))
	sizes := []int64{1, 2, 3, 4, 5, 7, 8, 9, 15, 16, 17, 255, 256, 257, 1000, 2047, 2048}
	for range 24 {
		sizes = append(sizes, 1+rng.Int64N(treeSize))
	}
	for _, size := range sizes {
		for _, index := range slices.Compact([]int64{0, rng.Int64N(size), size - 1}) {
			v.Inclusion = append(v.Inclusion, inclusion{Size: size, Index: index, Proof: hashList(must(tlog.ProveRecord(size, index, tree)))})
		}
		for _, old := range slices.Compact([]int64{1, 1 + rng.Int64N(size), size}) {
			v.Consistency = append(v.Consistency, consistency{OldSize: old, NewSize: size, Proof: hashList(must(tlog.ProveTree(size, old, tree)))})
		}
	}
}

// largeTrees covers the sizes where an operator of 32 bits, or an integer above 2^53 - 1, gives a different result.
func (v *vectors) largeTrees() {
	edges := []int64{1<<31 - 1, 1 << 31, 1<<31 + 1, 1<<32 - 1, 1 << 32, 1<<32 + 1}
	for _, size := range append(slices.Clone(edges), 1<<52-1, 1<<52, maxBuilt) {
		v.BuiltRoots = append(v.BuiltRoots, root{size, must(tlog.TreeHash(size, indexHashes))})
		leaf := size - 1
		v.BuiltLeaves = append(v.BuiltLeaves, storedLeaf{leaf, must(tlog.StoredHashesForRecordHash(leaf, tlog.RecordHash(nil), indexHashes))})
		for _, index := range []int64{0, size / 3, size - 1} {
			v.BuiltIncl = append(v.BuiltIncl, inclusion{Size: size, Index: index, Proof: hashList(must(tlog.ProveRecord(size, index, indexHashes)))})
		}
		for _, old := range []int64{1, size / 3, size - 1} {
			v.BuiltCons = append(v.BuiltCons, consistency{OldSize: old, NewSize: size, Proof: hashList(must(tlog.ProveTree(size, old, indexHashes)))})
		}
	}
	for _, size := range append(slices.Clone(edges), maxBuilt, maxBuilt+1, maxInteger) {
		for _, index := range []int64{0, size / 3, size - 2, size - 1} {
			tree := newOneLeafTree(index)
			leaf, newRoot := tree.hash(0, index), must(tlog.TreeHash(size, tree))
			p := must(tlog.ProveRecord(size, index, tree))
			if err := tlog.CheckRecord(p, size, newRoot, index, leaf); err != nil {
				panic(err)
			}
			v.CheckedIncl = append(v.CheckedIncl, inclusion{size, index, &leaf, &newRoot, hashList(p)})
			old := index + 1
			oldRoot := must(tlog.TreeHash(old, tree))
			t := must(tlog.ProveTree(size, old, tree))
			if err := tlog.CheckTree(t, size, newRoot, old, oldRoot); err != nil {
				panic(err)
			}
			v.CheckedCons = append(v.CheckedCons, consistency{old, size, &oldRoot, &newRoot, hashList(t)})
		}
	}
}

func (v *vectors) texts(tree *memTree, roots []tlog.Hash) {
	signer := logSigner(origin, 3)
	policy := must(torchwood.ParsePolicy([]byte("log " + v.Vkey + "\nquorum none\n")))
	sign := func(text string) string { return string(must(note.Sign(&note.Note{Text: text}, signer))) }
	for _, c := range []torchwood.Checkpoint{
		{Origin: origin, Tree: tlog.Tree{N: 0, Hash: must(tlog.TreeHash(0, tree))}},
		{Origin: origin, Tree: tlog.Tree{N: 1, Hash: roots[0]}},
		{Origin: origin, Tree: tlog.Tree{N: 256, Hash: roots[255]}, Extension: "first extension\nsecond — extension\n"},
		{Origin: origin, Tree: tlog.Tree{N: maxInteger, Hash: roots[9]}},
	} {
		text := c.String()
		must(torchwood.ParseCheckpoint(text))
		extensions := []string{}
		if c.Extension != "" {
			extensions = strings.Split(strings.TrimSuffix(c.Extension, "\n"), "\n")
		}
		v.Checkpoints = append(v.Checkpoints, checkpoint{c.Origin, c.N, c.Hash, extensions, text, sign(text)})
	}
	v.Notes = noteCases(v.Vkey, signer, v.Checkpoints[1].Note)
	for i, size := range []int64{1, 2, 257, treeSize} {
		signed := sign(torchwood.Checkpoint{Origin: origin, Tree: tlog.Tree{N: size, Hash: roots[size-1]}}.String())
		index := size / 2
		p := proof.TLogProof{Index: uint64(index), Checkpoint: []byte(signed)}
		hashes := must(tlog.ProveRecord(size, index, tree))
		for _, h := range hashes {
			p.Hashes = append(p.Hashes, h)
		}
		file := proofFile{Index: index, Proof: hashList(hashes), Checkpoint: signed, Leaf: tlog.RecordHash(leafData(index))}
		// The four files: no extra line, an empty one, and two with data.
		if i > 0 {
			p.ExtraData = bytes.Repeat([]byte{0xfe}, (i-1)*20)
			extra := base64.StdEncoding.EncodeToString(p.ExtraData)
			file.Extra = &extra
		}
		file.Text = string(p.Marshal())
		if err := torchwood.VerifyProof(policy, file.Leaf, []byte(file.Text)); err != nil {
			panic(err)
		}
		v.ProofFiles = append(v.ProofFiles, file)
	}
}

func (v *vectors) tilesAndBundle() {
	tiles := tlog.NewTiles(torchwood.TileHeight, 0, 70_000)
	tiles = append(tiles[:3], tiles[len(tiles)-5:]...)
	for _, n := range []int64{0, 7, 999, 1000, 1_234_067, maxInteger} {
		tiles = append(tiles, tlog.Tile{H: torchwood.TileHeight, L: -1, N: n, W: 256}, tlog.Tile{H: torchwood.TileHeight, L: -1, N: n, W: 255})
	}
	for _, t := range tiles {
		x := tile{Level: t.L, Index: t.N, Width: t.W, Path: torchwood.TilePath(t)}
		if t.L == -1 {
			x.Level = "entries"
		}
		if must(torchwood.ParseTilePath(x.Path)) != t {
			panic(x.Path)
		}
		v.Tiles = append(v.Tiles, x)
	}
	var bundle []byte
	for _, entry := range [][]byte{{}, leafData(1), bytes.Repeat([]byte{7}, 300), leafData(3)} {
		bundle = must(torchwood.AppendTileEntry(bundle, entry))
		v.BundleEntries = append(v.BundleEntries, base64.StdEncoding.EncodeToString(entry))
	}
	v.Bundle = base64.StdEncoding.EncodeToString(bundle)
}

func openNote(text string, vkeys []string) error {
	var known []note.Verifier
	for _, k := range vkeys {
		known = append(known, must(note.NewVerifier(k)))
	}
	_, err := note.Open([]byte(text), note.VerifierList(known...))
	return err
}

const base64Alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"

// setUnusedBit gives a second text for the same bytes. The base64 text must end with one "=".
func setUnusedBit(text string) string {
	b := []byte(text)
	last := len(b) - 2
	b[last] = base64Alphabet[strings.IndexByte(base64Alphabet, b[last])|1]
	return string(b)
}

// noteCases gives the answer of Go for each edge of signed-note. `Accept` is that answer.
func noteCases(vkey string, signer note.Signer, good string) []noteCase {
	text, sigs, _ := strings.Cut(good, "\n\n")
	text += "\n"
	name, sig, _ := strings.Cut(strings.TrimPrefix(strings.TrimSuffix(sigs, "\n"), "— "), " ")
	raw := must(base64.StdEncoding.DecodeString(sig))
	bad := bytes.Clone(raw)
	bad[10] ^= 1
	otherID := bytes.Clone(raw)
	otherID[0] ^= 1
	line := func(name string, sig []byte) string {
		return "— " + name + " " + base64.StdEncoding.EncodeToString(sig) + "\n"
	}
	unknown := line("witness.example/w1", raw)
	unknownLines := func(count int) string {
		var s strings.Builder
		for i := range count {
			s.WriteString(line(fmt.Sprintf("witness.example/w%d", i), raw))
		}
		return s.String()
	}
	rootLine := strings.Split(text, "\n")[2]
	otherRoot := must(note.Sign(&note.Note{Text: strings.Replace(text, rootLine, setUnusedBit(rootLine), 1)}, signer))
	cases := []noteCase{
		{Name: "valid", Note: good},
		{Name: "unknown key after a valid line", Note: good + unknown},
		{Name: "unknown key before a valid line", Note: text + "\n" + unknown + line(name, raw)},
		{Name: "100 lines", Note: good + unknownLines(99)},
		{Name: "101 lines", Note: good + unknownLines(100)},
		{Name: "bad signature", Note: text + "\n" + line(name, bad)},
		{Name: "changed text", Note: strings.Replace(good, "\n1\n", "\n2\n", 1)},
		{Name: "key ID of a different key", Note: text + "\n" + line(name, otherID)},
		{Name: "valid line, then a bad line of the same key", Note: good + line(name, bad)},
		{Name: "valid line two times", Note: good + line(name, raw)},
		{Name: "signature with an unused bit", Note: text + "\n— " + name + " " + setUnusedBit(sig) + "\n"},
		{Name: "root hash with an unused bit", Note: string(otherRoot)},
		{Name: "short signature", Note: text + "\n" + line(name, raw[:67])},
		{Name: "key ID only", Note: text + "\n" + line(name, raw[:4])},
		{Name: "no final newline", Note: strings.TrimSuffix(good, "\n")},
		{Name: "no signature", Note: text + "\n"},
		{Name: "no empty line", Note: text},
		{Name: "tab", Note: strings.Replace(good, "log\n", "log\t\n", 1)},
		{Name: "carriage return", Note: strings.ReplaceAll(good, "\n", "\r\n")},
		{Name: "plus in the name", Note: good + line("a+b", raw)},
		{Name: "next-line character in the name", Note: good + line("a\u0085b", raw)},
		{Name: "no name", Note: good + line("", raw)},
		{Name: "hyphen in place of the em dash", Note: strings.Replace(good, "— ", "- ", 1)},
	}
	for i := range cases {
		cases[i].Vkeys = []string{vkey}
		cases[i].Accept = openNote(cases[i].Note, cases[i].Vkeys) == nil
	}
	return cases
}
