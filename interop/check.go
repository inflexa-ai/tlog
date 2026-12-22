package main

import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"

	"filippo.io/torchwood"
	"github.com/transparency-dev/formats/proof"
	"golang.org/x/mod/sumdb/tlog"
)

// written is what scripts/interop.mjs wrote with the package.
type written struct {
	Vkeys      []string `json:"vkeys"`
	Notes      []string `json:"notes"`
	Policy     string   `json:"policy"`
	Policies   []string `json:"policies"`
	ProofFiles []struct {
		Leaf string `json:"leaf"`
		Text string `json:"text"`
	} `json:"proofFiles"`
}

func check(r io.Reader) error {
	var w written
	if err := json.NewDecoder(r).Decode(&w); err != nil {
		return err
	}
	if len(w.Notes) == 0 || len(w.ProofFiles) == 0 || len(w.Policies) == 0 {
		return errors.New("the file holds no output")
	}
	for i, n := range w.Notes {
		if err := openNote(n, w.Vkeys); err != nil {
			return fmt.Errorf("note %d: %w", i, err)
		}
	}
	for i, p := range w.Policies {
		if _, err := torchwood.ParsePolicy([]byte(p)); err != nil {
			return fmt.Errorf("policy %d: %w", i, err)
		}
	}
	policy, err := torchwood.ParsePolicy([]byte(w.Policy))
	if err != nil {
		return err
	}
	for i, f := range w.ProofFiles {
		var p proof.TLogProof
		if err := p.Unmarshal([]byte(f.Text)); err != nil {
			return fmt.Errorf("proof file %d: %w", i, err)
		}
		if err := torchwood.VerifyProof(policy, tlog.RecordHash(must(base64.StdEncoding.DecodeString(f.Leaf))), []byte(f.Text)); err != nil {
			return fmt.Errorf("proof file %d: %w", i, err)
		}
	}
	fmt.Printf("interop: Go reads the output: %d notes, %d policies, %d proof files\n", len(w.Notes), len(w.Policies), len(w.ProofFiles))
	return nil
}
