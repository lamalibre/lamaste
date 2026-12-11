/**
 * Whether the curl these tests run would be refused for presenting the
 * admin certificate (core `probeCurl`: it was seen to present a client
 * certificate before verifying the server): the refusal message, or null.
 * On such a curl every request is refused before curl runs, and the tests
 * that expect an answer expect that refusal instead. Not a test file itself.
 */

import { probeCurl } from '@lamalibre/lamaste';

/** @type {string | null} */
export const CURL_REFUSAL = (await probeCurl('curl')).refusal;
