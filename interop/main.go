// Command interop makes the reference vectors of the package with the Go libraries, and reads what the package writes.
//
//	go run . vectors > ../src/test/vectors.json
//	node ../scripts/interop.mjs | go run . check
//
// It also runs the Go side of scripts/bench.mjs.
package main

import (
	"fmt"
	"os"
)

func main() {
	if err := run(os.Args[1:]); err != nil {
		fmt.Fprintln(os.Stderr, "interop:", err)
		os.Exit(1)
	}
}

func run(args []string) error {
	switch {
	case len(args) == 1 && args[0] == "vectors":
		return writeVectors(os.Stdout)
	case len(args) == 1 && args[0] == "check":
		return check(os.Stdin)
	case len(args) == 1 && args[0] == "bench":
		return bench(os.Stdin, os.Stdout, "")
	case len(args) == 2 && args[0] == "bench":
		return bench(os.Stdin, os.Stdout, args[1])
	}
	return fmt.Errorf("usage: interop vectors | check | bench [<file for a CPU profile>]")
}

func must[T any](v T, err error) T {
	if err != nil {
		panic(err)
	}
	return v
}
