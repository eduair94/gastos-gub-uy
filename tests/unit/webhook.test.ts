import assert from 'node:assert/strict'
import { assertPublicHttpsUrl, isPublicAddress, postToPublicUrl, publicLookup } from '../../shared/net/public-host'
import { generateWebhookSecret, signPayload } from '../../shared/webhooks/sign'

// signPayload: stable + prefixed
const sig = signPayload('s3cr3t', '{"a":1}')
assert.match(sig, /^sha256=[0-9a-f]{64}$/, 'signature shape')
assert.equal(sig, signPayload('s3cr3t', '{"a":1}'), 'signature deterministic')
assert.notEqual(sig, signPayload('other', '{"a":1}'), 'signature depends on secret')

// secret
assert.match(generateWebhookSecret(), /^whsec_[0-9A-Za-z_-]+$/, 'secret shape')
assert.notEqual(generateWebhookSecret(), generateWebhookSecret(), 'secrets unique')

// URL: allowed
assert.doesNotThrow(() => assertPublicHttpsUrl('https://hooks.zapier.com/hooks/catch/1/abc'), 'public https ok')
assert.doesNotThrow(() => assertPublicHttpsUrl('https://webhook.site/uuid'), 'public https ok 2')

// URL: rejected
for (const bad of [
  'http://example.com', // not https
  'ftp://example.com', // not https
  'https://localhost', // localhost
  'https://foo.local', // .local
  'https://127.0.0.1', // loopback
  'https://10.1.2.3', // private
  'https://192.168.0.1', // private
  'https://172.16.0.1', // private
  'https://169.254.0.1', // link-local
  'https://100.64.0.1', // CGNAT
  'https://[::1]', // IPv6 loopback
  'https://localhost.', // punto final
  'https://foo.internal.', // punto final
  'https://2130706433', // 127.0.0.1 en decimal
  'https://[::ffff:10.0.0.1]', // IPv4 envuelta
  'not a url', // garbage
]) {
  assert.throws(() => assertPublicHttpsUrl(bad), new RegExp('.'), `rejects ${bad}`)
}

// IP: el control corre al conectar
for (const ip of ['127.0.0.1', '10.0.0.1', '169.254.169.254', '::1', '::', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1', '64:ff9b::7f00:1', '64:ff9b:1::7f00:1', '2002:7f00:1::', '::7f00:1', 'fec0::1', 'x']) {
  assert.equal(isPublicAddress(ip), false, `interna: ${ip}`)
}
for (const ip of ['8.8.8.8', '104.16.0.1', '2606:4700::1111']) assert.equal(isPublicAddress(ip), true, `pública: ${ip}`)

async function main() {
  // Un nombre que resuelve a loopback no pasa. `localhost` resuelve sin DNS externo.
  const error = await new Promise<Error | null>(resolve => publicLookup('localhost', {}, e => resolve(e)))
  assert.match(String(error?.message), /pública/, 'loopback por nombre')
  await assert.rejects(postToPublicUrl('https://127.0.0.1:1/', '{}', {}, 1000), /IP no permitido/)
  console.log('webhook.test OK')
}
void main()
