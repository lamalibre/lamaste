#!/usr/bin/env bash
# Writes the PKCS#12 fixture matrix with OpenSSL 3.4 or later (PBMAC1 needs 3.4).
# Test-only keys: they protect nothing. Run from this directory; then run node-verdicts.cjs
# under each supported Node to fill in manifest.json's verdicts.
set -euo pipefail
openssl version | grep -Eq '^OpenSSL ([4-9]|3\.([4-9]|[1-9][0-9]))' || { echo "OpenSSL >= 3.4 needed" >&2; exit 1; }
rm -f ./*.p12 ./*.pem
openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -days 36500 \
  -subj /CN=lamaste-tls-fixture-ca -keyout ca-key.pem -out ca.pem 2>/dev/null
openssl req -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -subj /CN=agent:fixture \
  -keyout leaf-key.pem -out leaf.csr 2>/dev/null
openssl x509 -req -in leaf.csr -CA ca.pem -CAkey ca-key.pem -days 36500 -out leaf.pem 2>/dev/null
openssl req -x509 -newkey rsa:2048 -nodes -days 36500 -subj /CN=agent:rsa-fixture \
  -keyout rsa-key.pem -out rsa.pem 2>/dev/null
rm -f leaf.csr ca-key.pem

entries=()
n=0
add() { # add <password> <key: ec|rsa> <openssl args...>
  local password="$1" kind="$2"; shift 2
  n=$((n + 1))
  local file; file=$(printf '%03d.p12' "$n")
  local in=(-in leaf.pem -inkey leaf-key.pem -certfile ca.pem)
  [ "$kind" = rsa ] && in=(-in rsa.pem -inkey rsa-key.pem)
  if openssl pkcs12 -export "${in[@]}" -passout "pass:$password" "$@" -out "$file" 2>/dev/null; then
    entries+=("$(printf '{"file":"%s","key":"%s","password":"%s","args":"%s"}' "$file" "$kind" "$password" "$*")")
  else
    echo "openssl refused: $*" >&2
    exit 1
  fi
}

for pbe in PBE-SHA1-3DES PBE-SHA1-2DES AES-128-CBC AES-192-CBC AES-256-CBC DES-EDE3-CBC; do
  for mac in sha1 sha256 sha384 sha512; do add pw ec -keypbe "$pbe" -certpbe "$pbe" -macalg "$mac"; done
done
for c in aes-128-ecb aes-192-ecb aes-256-ofb aes-256-cfb aes-128-cfb8 \
  camellia-128-cbc camellia-192-cbc camellia-256-cbc camellia-128-ecb camellia-128-ofb camellia-128-cfb camellia-256-ctr \
  aria-128-cbc aria-192-cbc aria-256-cbc aria-128-ecb aria-128-ofb aria-128-cfb aria-256-ctr \
  sm4-cbc sm4-ecb sm4-ofb sm4-cfb sm4-ctr; do
  add pw ec -keypbe "$c" -certpbe "$c"
done
for m in md5 sha224 sha512-224 sha512-256 sha3-224 sha3-256 sha3-384 sha3-512 ripemd160 sm3 blake2b512 blake2s256; do
  add pw ec -macalg "$m"
done
add pw ec -nomac
add pw ec -pbmac1_pbkdf2
for md in sha1 sha224 sha384 sha512 sha3-256 sha512-224; do add pw ec -pbmac1_pbkdf2 -pbmac1_pbkdf2_md "$md"; done
add pw ec -certpbe NONE
add pw ec -keypbe NONE -certpbe NONE
add pw ec -keypbe NONE -certpbe NONE -nomac
add pw ec -iter 1
add pw ec -noiter -nomaciter
add "" ec
add "" ec -nomac
add "ğüşİ" ec
add "ğüşİ" ec -pbmac1_pbkdf2
add pw rsa -keypbe PBE-SHA1-3DES -certpbe PBE-SHA1-3DES -macalg sha1
add pw ec -legacy
add pw ec -legacy -keypbe PBE-SHA1-RC2-40 -certpbe PBE-SHA1-RC2-40
add pw ec -legacy -keypbe PBE-SHA1-RC2-128 -certpbe PBE-SHA1-3DES
add pw ec -legacy -certpbe PBE-SHA1-RC4-128
add pw ec -legacy -keypbe DES-CBC -certpbe DES-CBC
add pw ec -legacy -keypbe BF-CBC -certpbe AES-256-CBC

{
  echo '{'
  echo '  "generatedWith": "'"$(openssl version | cut -d' ' -f1-2)"'",'
  echo '  "fixtures": ['
  for i in "${!entries[@]}"; do
    sep=','; [ "$i" -eq $((${#entries[@]} - 1)) ] && sep=''
    echo "    ${entries[$i]}$sep"
  done
  echo '  ]'
  echo '}'
} > manifest.json
echo "wrote ${#entries[@]} fixtures"
