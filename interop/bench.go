package main

import (
	"bufio"
	"bytes"
	"context"
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/base64"
	"fmt"
	"io"
	"os"
	"runtime"
	"runtime/pprof"
	"time"

	"filippo.io/torchwood"
	"github.com/transparency-dev/formats/proof"
	"golang.org/x/mod/sumdb/note"
	"golang.org/x/mod/sumdb/tlog"
)

var sink any

// profileRate is in hertz. The default of `StartCPUProfile` is 100, which is too coarse for a case of some
// milliseconds. The runtime keeps this first rate, and prints that StartCPUProfile cannot set its own.
const profileRate = 1000

// bench reads lines of `<case> <milliseconds>`. For each line, it calls the case for that time, and writes the
// nanoseconds of one call. With a path, it writes a CPU profile that has the name of the case as a label.
func bench(in io.Reader, out io.Writer, profile string) error {
	cases := benchCases()
	if profile != "" {
		file, err := os.Create(profile)
		if err != nil {
			return err
		}
		runtime.SetCPUProfileRate(profileRate)
		if err := pprof.StartCPUProfile(file); err != nil {
			return err
		}
		defer pprof.StopCPUProfile()
	}
	for lines := bufio.NewScanner(in); lines.Scan(); {
		var name string
		var milliseconds int
		if _, err := fmt.Sscan(lines.Text(), &name, &milliseconds); err != nil {
			return err
		}
		call, ok := cases[name]
		if !ok {
			return fmt.Errorf("no case %q", name)
		}
		var ns float64
		pprof.Do(context.Background(), pprof.Labels("case", name), func(context.Context) {
			ns = timeOf(call, time.Duration(milliseconds)*time.Millisecond)
		})
		fmt.Fprintln(out, ns)
	}
	return nil
}

// timeOf looks at the clock after 8 calls, as scripts/bench-cases.mjs does for a slow case, or after 64 calls.
func timeOf(call func(i int), limit time.Duration) float64 {
	calls, batch := 0, 64
	start := time.Now()
	for time.Since(start) < limit {
		for range batch {
			call(calls)
			calls++
		}
		if calls == batch && time.Since(start) > time.Millisecond {
			batch = 8
		}
	}
	return float64(time.Since(start).Nanoseconds()) / float64(calls)
}

// The types below replace Ed25519 in the cases with the prefix "own/". Their time is that of the code around it.
type (
	trustingVerifier struct{ note.Verifier }
	trustingPolicy   struct{ torchwood.Policy }
	constantSigner   struct {
		note.Signer
		signature []byte
	}
)

func (trustingVerifier) Verify(_, _ []byte) bool { return true }

func (p trustingPolicy) Verifier(name string, hash uint32) (note.Verifier, error) {
	v, err := p.Policy.Verifier(name, hash)
	return trustingVerifier{v}, err
}

func (s constantSigner) Sign([]byte) ([]byte, error) { return s.signature, nil }

// benchCases has the same names and inputs as scripts/bench-cases.mjs.
func benchCases() map[string]func(i int) {
	cases := map[string]func(i int){}
	add := func(name string, call func(i int)) { cases[name] = call }
	const large = 100_000
	tree := &memTree{}
	for n := range int64(large) {
		tree.append(n, leafData(n))
	}
	for _, size := range []int{49, 65, 1025, 65537} {
		data := make([]byte, size)
		add(fmt.Sprintf("primitive/sha256-%d", size), func(int) { sink = sha256.Sum256(data) })
	}
	key, message := newKey(3), make([]byte, 68)
	public, signature := key.Public().(ed25519.PublicKey), ed25519.Sign(key, message)
	add("primitive/sign", func(int) { sink = ed25519.Sign(key, message) })
	add("primitive/verify", func(int) { sink = ed25519.Verify(public, message, signature) })
	for _, size := range []int{64, 1024, 65536} {
		data := make([]byte, size)
		add(fmt.Sprintf("leafHash/%d", size), func(int) { sink = tlog.RecordHash(data) })
	}
	left, right := tree.hashes[0], tree.hashes[1]
	add("nodeHash", func(int) { left = tlog.NodeHash(left, right) })
	add("storedHashIndex", func(i int) { sink = tlog.StoredHashIndex(i%8, int64(i)*7919%large) })
	add("storedHashes", func(i int) {
		n := int64(i) * 7919 % large
		sink = must(tlog.StoredHashesForRecordHash(n, left, tree))
	})
	signer := logSigner(origin, 3)
	vkey := logVkey(origin, 3)
	onlyLog := "log " + vkey + "\nquorum none\n"
	for _, size := range []int64{100, large} {
		at := func(name string) string { return fmt.Sprintf("%s/%d", name, size) }
		index := func(i int) int64 { return int64(i) * 7919 % size }
		add(at("treeHash"), func(int) { sink = must(tlog.TreeHash(size, tree)) })
		root := must(tlog.TreeHash(size, tree))
		add(at("proveInclusion"), func(i int) { sink = must(tlog.ProveRecord(size, index(i), tree)) })
		add(at("proveConsistency"), func(i int) { sink = must(tlog.ProveTree(size, index(i)+1, tree)) })
		proofs := make([]tlog.RecordProof, 64)
		treeProofs := make([]tlog.TreeProof, 64)
		oldRoots := make([]tlog.Hash, 64)
		for i := range proofs {
			proofs[i] = must(tlog.ProveRecord(size, index(i), tree))
			treeProofs[i] = must(tlog.ProveTree(size, index(i)+1, tree))
			oldRoots[i] = must(tlog.TreeHash(index(i)+1, tree))
		}
		add(at("verifyInclusion"), func(i int) {
			i %= 64
			n := index(i)
			if err := tlog.CheckRecord(proofs[i], size, root, n, tree.hashes[tlog.StoredHashIndex(0, n)]); err != nil {
				panic(err)
			}
		})
		add(at("verifyConsistency"), func(i int) {
			i %= 64
			if err := tlog.CheckTree(treeProofs[i], size, root, index(i)+1, oldRoots[i]); err != nil {
				panic(err)
			}
		})
		text := torchwood.Checkpoint{Origin: origin, Tree: tlog.Tree{N: size, Hash: root}}.String()
		signed := must(note.Sign(&note.Note{Text: text}, signer))
		policy := must(torchwood.ParsePolicy([]byte(onlyLog)))
		texts := make([][]byte, 64)
		for i := range texts {
			hashes := make([][32]byte, len(proofs[i]))
			for j, h := range proofs[i] {
				hashes[j] = h
			}
			texts[i] = proof.TLogProof{Index: uint64(index(i)), Hashes: hashes, Checkpoint: signed}.Marshal()
		}
		parsed := make([]proof.TLogProof, 64)
		for i := range parsed {
			if err := parsed[i].Unmarshal(texts[i]); err != nil {
				panic(err)
			}
		}
		add(at("formatTlogProof"), func(i int) { sink = parsed[i%64].Marshal() })
		add(at("parseTlogProof"), func(i int) {
			var p proof.TLogProof
			if err := p.Unmarshal(texts[i%64]); err != nil {
				panic(err)
			}
			sink = p
		})
		for prefix, policy := range map[string]torchwood.Policy{"": policy, "own/": trustingPolicy{policy}} {
			add(prefix+at("verifyTlogProof"), func(i int) {
				i %= 64
				if err := torchwood.VerifyProof(policy, tree.hashes[tlog.StoredHashIndex(0, index(i))], texts[i]); err != nil {
					panic(err)
				}
			})
		}
		if size != large {
			continue
		}
		add("formatCheckpoint", func(int) {
			sink = torchwood.Checkpoint{Origin: origin, Tree: tlog.Tree{N: size, Hash: root}}.String()
		})
		add("parseCheckpoint", func(int) { sink = must(torchwood.ParseCheckpoint(text)) })
		for prefix, policy := range map[string]torchwood.Policy{"": policy, "own/": trustingPolicy{policy}} {
			add(prefix+"openCheckpoint", func(int) {
				c, _, err := torchwood.VerifyCheckpoint(signed, policy)
				sink = must(c, err)
			})
		}
		for prefix, signer := range map[string]note.Signer{"": signer, "own/": constantSigner{signer, make([]byte, ed25519.SignatureSize)}} {
			add(prefix+"signNote", func(int) { sink = must(note.Sign(&note.Note{Text: text}, signer)) })
		}
		many := string(signed)
		for i := range 15 {
			many += fmt.Sprintf("— witness.example/w%d %s\n", i, base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{byte(i)}, 76)))
		}
		verifier := must(note.NewVerifier(vkey))
		for prefix, verifier := range map[string]note.Verifier{"": verifier, "own/": trustingVerifier{verifier}} {
			known := note.VerifierList(verifier)
			add(prefix+"openNote/1", func(int) { sink = must(note.Open(signed, known)) })
			add(prefix+"openNote/16", func(int) { sink = must(note.Open([]byte(many), known)) })
		}
	}
	pub := newKey(3).Public().(ed25519.PublicKey)
	add("formatVkey", func(int) { sink = must(note.NewEd25519VerifierKey(origin, pub)) })
	add("parseVkey", func(int) { sink = must(note.NewVerifier(vkey)) })
	add("parsePolicy/log", func(int) { sink = must(torchwood.ParsePolicy([]byte(onlyLog))) })
	witnesses := []byte(policyText())
	add("parsePolicy/witnesses", func(int) { sink = must(torchwood.ParsePolicy(witnesses)) })
	add("tilePath", func(i int) { sink = torchwood.TilePath(tlog.Tile{H: 8, L: 1, N: 1234067 + int64(i%8), W: 256}) })
	paths := make([]string, 8)
	for i := range paths {
		paths[i] = torchwood.TilePath(tlog.Tile{H: 8, L: 1, N: 1234067 + int64(i), W: 256})
	}
	add("parseTilePath", func(i int) { sink = must(torchwood.ParseTilePath(paths[i%8])) })
	var bundle []byte
	for i := range int64(256) {
		bundle = must(torchwood.AppendTileEntry(bundle, leafData(i)))
	}
	add("readEntryBundle", func(int) {
		var entries [][]byte
		for rest := bundle; len(rest) > 0; {
			entry, next, err := torchwood.ReadTileEntry(rest)
			if err != nil {
				panic(err)
			}
			entries, rest = append(entries, entry), next
		}
		sink = entries
	})
	return cases
}
