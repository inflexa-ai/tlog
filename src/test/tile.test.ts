import { describe, expect, test } from "bun:test";

import { parseTilePath, readEntryBundle, tilePath } from "../index.ts";
import { expectCode } from "./errors.ts";

describe("tile paths", () => {
    test("the edges of each field write and read back", () => {
        for (const [level, index, width, path] of [
            [0, 0, 256, "tile/0/000"],
            [63, 999, 1, "tile/63/999.p/1"],
            [1, 1000, 255, "tile/1/x001/000.p/255"],
            ["entries", 1_234_067, 256, "tile/entries/x001/x234/067"],
            ["entries", Number.MAX_SAFE_INTEGER, 10, "tile/entries/x009/x007/x199/x254/x740/991.p/10"],
        ] as const) {
            const tile = { level, index, width };
            expect(tilePath(tile)).toBe(path);
            expect(parseTilePath(path)).toEqual(tile);
        }
    });

    test("a tile outside its ranges is refused", () => {
        const tile = { level: 0, index: 0, width: 256 };
        for (const wrong of [-1, 0.5, Number.NaN]) {
            for (const field of ["level", "index", "width"]) expectCode(() => tilePath({ ...tile, [field]: wrong }), "RANGE_INVALID");
        }
        for (const wrong of [{ level: 64 }, { index: 2 ** 53 }, { width: 0 }, { width: 257 }])
            expectCode(() => tilePath({ ...tile, ...wrong }), "RANGE_INVALID");
    });

    test("Scenario: Second spelling", () => {
        const levels = [
            "tile/00/000",
            "tile/01/000",
            "tile/64/000",
            "tile/-1/000",
            "tile/1e1/000",
            "tile//000",
            "tile/ 1/000",
            "tile/Entries/000",
            "tile/8/entries/000",
        ];
        const widths = [
            "tile/0/000.p/256",
            "tile/0/000.p/0",
            "tile/0/000.p/01",
            "tile/0/000.p/",
            "tile/0/000.p",
            "tile/0/000.p/1.p/1",
            "tile/0/000.p/1/",
            "tile/0/000.p/257",
        ];
        const indexes = [
            "tile/0/x000/000",
            "tile/0/001/000",
            "tile/0/x001",
            "tile/0/x001/x000",
            "tile/0/0",
            "tile/0/0000",
            "tile/0/1000",
            "tile/0/",
            "tile/0",
            "tile/0/abc",
            "tile/0/xx01/000",
        ];
        const paths = ["", "/tile/0/000", "tile/0/000/", "Tile/0/000", "0/000", " tile/0/000", "tile/0/000\n", "tile\\0\\000"];
        for (const path of [...levels, ...widths, ...indexes, ...paths]) expectCode(() => parseTilePath(path), "TILE_PATH_MALFORMED");
    });

    test("an index above 2^53 - 1 is refused", () => {
        expectCode(() => parseTilePath("tile/0/x009/x007/x199/x254/x740/992"), "SIZE_UNSUPPORTED");
        expectCode(() => parseTilePath("tile/entries/x018/x446/x744/x073/x709/x551/615.p/1"), "SIZE_UNSUPPORTED");
    });
});

describe("entry bundles", () => {
    const record = (size: number, byte: number): number[] => [size >> 8, size & 255, ...Array.from({ length: size }, () => byte)];

    test("a bundle of 1 to 256 entries gives each entry, also an empty one and the longest one", () => {
        const sizes = [0, 1, 255, 256, 65_535];
        const entries = readEntryBundle(new Uint8Array(sizes.flatMap((size, i) => record(size, i + 1))));
        expect(entries).toEqual(sizes.map((size, i) => new Uint8Array(size).fill(i + 1)));
        expect(readEntryBundle(new Uint8Array(512))).toHaveLength(256);
        expect(readEntryBundle(new Uint8Array(2))).toEqual([new Uint8Array(0)]);
    });

    test("a bundle in a larger buffer reads only its own bytes", () => {
        const buffer = new Uint8Array([9, 9, ...record(2, 5), 9, 9]);
        expect(readEntryBundle(buffer.subarray(2, 6))).toEqual([new Uint8Array([5, 5])]);
        expectCode(() => readEntryBundle(buffer.subarray(2, 5)), "ENTRY_BUNDLE_MALFORMED");
    });

    test("Scenario: Cut bundle", () => {
        const bundle = [...record(3, 1), ...record(2, 2)];
        for (const wrong of [bundle.slice(0, -1), [...bundle, 0], [...bundle, 0, 1], [0], [1, 0, ...bundle]]) {
            expectCode(() => readEntryBundle(new Uint8Array(wrong)), "ENTRY_BUNDLE_MALFORMED");
        }
    });

    test("an empty bundle and a bundle of 257 entries are refused", () => {
        expectCode(() => readEntryBundle(new Uint8Array(0)), "ENTRY_BUNDLE_MALFORMED");
        expectCode(() => readEntryBundle(new Uint8Array(514)), "ENTRY_BUNDLE_MALFORMED");
    });
});
