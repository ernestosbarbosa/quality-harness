// Erros do provedor que a app trata pelo nome. Os SDKs da Anthropic e da
// OpenAI põem o código HTTP em `status`; 401 e 403 querem dizer chave errada,
// revogada ou sem permissão, e nenhuma nova tentativa resolve isso.
export function isAuthError(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !("status" in error)) return false;
  return error.status === 401 || error.status === 403;
}
