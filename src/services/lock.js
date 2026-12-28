let last = Promise.resolve();

/**
 * Runs changes to names one after another. A check such as "is this name free?" then still holds
 * when the change is made. Only quick work belongs in here, never the transfer of a file.
 */
export function locked(change) {
    const result = last.then(change);
    last = result.catch(() => {});
    return result;
}
