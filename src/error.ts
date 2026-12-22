export type TlogErrorCode =
    | "BASE64_MALFORMED"
    | "CHECKPOINT_MALFORMED"
    | "CONSISTENCY_INVALID"
    | "ED25519_UNSUPPORTED"
    | "ENTRY_BUNDLE_MALFORMED"
    | "HASH_MALFORMED"
    | "HASH_READER_INVALID"
    | "INCLUSION_INVALID"
    | "KEY_ID_MISMATCH"
    | "KEY_MALFORMED"
    | "KEY_UNSUPPORTED"
    | "NOTE_MALFORMED"
    | "ORIGIN_MISMATCH"
    | "POLICY_MALFORMED"
    | "PROOF_MALFORMED"
    | "QUORUM_UNSUPPORTED"
    | "RANGE_INVALID"
    | "SIGNATURE_DUPLICATE"
    | "SIGNATURE_INVALID"
    | "SIGNATURE_MISSING"
    | "SIZE_UNSUPPORTED"
    | "TILE_PATH_MALFORMED";

export class TlogError extends Error {
    readonly code: TlogErrorCode;

    constructor(code: TlogErrorCode, message: string) {
        super(message);
        this.name = "TlogError";
        this.code = code;
    }
}
