/** Runs the Go vectors with each implementation of Ed25519, and returns the cases that fail. Node and a page call it. */
export async function failedVectors(tlog, vectorCases, vectors) {
    const failures = [];
    for (const ed25519 of ["webcrypto", "noble"]) {
        for (const { name, run } of vectorCases(tlog, vectors, ed25519)) {
            // oxlint-disable-next-line no-await-in-loop -- one case at a time gives a failure its name
            await Promise.resolve()
                .then(run)
                .catch((error) => failures.push(`vector "${name}" with ${ed25519}: ${error.message}`));
        }
    }
    return failures;
}
