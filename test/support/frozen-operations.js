// The operations, but every Document passed in is deep-frozen first (ADR 0013): a test that
// reaches an in-place mutation of a Document fails loudly. Drop-in for core/operations.js.
import * as operations from "../../core/operations.js";
import { deepFreeze } from "./freeze.js";

export const applyTransaction = (document, transaction) => operations.applyTransaction(deepFreeze(document), transaction);
export const applyWithInverse = (document, list) => operations.applyWithInverse(deepFreeze(document), list);
