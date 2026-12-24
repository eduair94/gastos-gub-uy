// Qué Node acepta el build del dashboard. Lo usan check-node.mjs y deploy-dashboard.mjs.
// El rango es el `engines.node` de Nuxt 4 y es el mismo de app/package.json.

/** `^22.22.3 || ^24.15.0 || >=26.0.0` */
export function supportsNuxt(version) {
  const [major, minor, patch] = version.replace(/^v/, '').split('.').map(Number)
  const from = (m, p) => minor > m || (minor === m && patch >= p)
  if (major === 22) return from(22, 3)
  if (major === 24) return from(15, 0)
  return major >= 26
}

/** El deploy compila siempre con una versión LTS ya probada, aunque el proceso corra en otra. */
export function isDeployBuildNode(version) {
  return /^v?(22|24)\./.test(version) && supportsNuxt(version)
}
