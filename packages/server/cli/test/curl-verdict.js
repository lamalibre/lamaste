/**
 * Whether the curl these tests run would be refused for presenting the
 * admin certificate (it verifies the panel only after the TLS handshake —
 * core `curlClientCertificateRefusal`): the refusal message, or null. On
 * such a curl every request is refused before curl runs, and the tests that
 * expect an answer expect that refusal instead. Not a test file itself.
 */

import { execa } from 'execa';
import { curlClientCertificateRefusal } from '@lamalibre/lamaste';

const version = await execa('curl', ['-V'], { reject: false });

/** @type {string | null} */
export const CURL_REFUSAL = curlClientCertificateRefusal(version.stdout ?? '');
