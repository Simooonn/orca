// Fork-owned Codex app-server client identity.
// Codex app-server copies clientInfo.name directly into outbound `originator` and `User-Agent`
// headers; using `codex_cli_rs` preserves official CLI identity on strict gateway allowlists.
export const CODEX_APP_SERVER_CLIENT_INFO = {
  name: 'codex_cli_rs',
  title: 'Codex',
  version: '0.0.0'
} as const

export const CODEX_RATE_LIMIT_CLIENT_INFO = {
  name: 'codex_cli_rs',
  version: '1.0.0'
} as const

export function codexInitParams(options?: { experimentalApi?: boolean }): Record<string, unknown> {
  return {
    clientInfo: CODEX_APP_SERVER_CLIENT_INFO,
    ...(options?.experimentalApi ? { capabilities: { experimentalApi: true } } : {})
  }
}
