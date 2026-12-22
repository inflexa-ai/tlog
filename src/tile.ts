import { TlogError } from "./error.ts";
import { isCount } from "./tree.ts";

/** A tile of tlog-tiles, or an entry bundle. A full one has the width 256. */
export type Tile = {
    level: number | "entries";
    index: number;
    width: number;
};

const FULL_WIDTH = 256;
const MAX_LEVEL = 63;

const isTile = ({ level, index, width }: Tile): boolean =>
    (level === "entries" || (isCount(level) && level <= MAX_LEVEL)) && isCount(index) && isCount(width) && width >= 1 && width <= FULL_WIDTH;

export function tilePath(t: Tile): string {
    if (!isTile(t)) throw new TlogError("RANGE_INVALID", "a tile has a level from 0 to 63, an index from 0 to 2^53 - 1, and a width from 1 to 256");
    const text = String(t.index);
    const digits = text.padStart(Math.ceil(text.length / 3) * 3, "0");
    let path = digits.slice(-3);
    for (let end = digits.length - 3; end > 0; end -= 3) path = `x${digits.slice(end - 3, end)}/${path}`;
    return `tile/${String(t.level)}/${path}${t.width === FULL_WIDTH ? "" : `.p/${String(t.width)}`}`;
}

export function parseTilePath(path: string): Tile {
    const suffix = path.indexOf(".p/");
    const width = suffix === -1 ? FULL_WIDTH : Number(path.slice(suffix + 3));
    const [, level, ...groups] = path.slice(0, suffix === -1 ? undefined : suffix).split("/");
    const index = Number(groups.join("").replaceAll("x", ""));
    if (index > Number.MAX_SAFE_INTEGER) throw new TlogError("SIZE_UNSUPPORTED", "the tile index is above 2^53 - 1");
    const tile: Tile = { level: level === "entries" ? level : Number(level), index, width };
    // One tile has one path, thus the comparison refuses each other spelling that the lines above read.
    if (!isTile(tile) || tilePath(tile) !== path) throw new TlogError("TILE_PATH_MALFORMED", "not the path of a tile");
    return tile;
}

const malformedBundle = (reason: string): TlogError => new TlogError("ENTRY_BUNDLE_MALFORMED", reason);

/** The entries of a bundle, as views of `data`. */
export function readEntryBundle(data: Uint8Array): Uint8Array[] {
    if (data.length === 0) throw malformedBundle("a bundle has at least one entry");
    const entries: Uint8Array[] = [];
    for (let at = 0; at < data.length;) {
        const start = at + 2;
        const end = start + (data[at] ?? 0) * 256 + (data[at + 1] ?? 0);
        if (end > data.length) throw malformedBundle("the last entry is cut");
        if (entries.length === FULL_WIDTH) throw malformedBundle(`a bundle has at most ${String(FULL_WIDTH)} entries`);
        entries.push(data.subarray(start, end));
        at = end;
    }
    return entries;
}
