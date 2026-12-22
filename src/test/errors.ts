import { expect } from "bun:test";

import { TlogError, type TlogErrorCode } from "../index.ts";

function assertCode(thrown: unknown, code: TlogErrorCode): void {
    const actual = thrown instanceof TlogError ? { name: thrown.name, code: thrown.code, hasMessage: thrown.message !== "" } : thrown;
    expect(actual).toEqual({ name: "TlogError", code, hasMessage: true });
}

export function expectCode(call: () => unknown, code: TlogErrorCode): void {
    let thrown: unknown;
    try {
        call();
    } catch (error) {
        thrown = error;
    }
    assertCode(thrown, code);
}

export async function expectRejection(promise: Promise<unknown>, code: TlogErrorCode): Promise<void> {
    const [result] = await Promise.allSettled([promise]);
    assertCode(result.status === "rejected" ? result.reason : undefined, code);
}
