import { expect, test } from "bun:test";

import * as tlog from "../index.ts";

test("the barrel exports exactly the public names", () => {
    expect(Object.keys(tlog).sort()).toEqual([]);
});
