import type { GraphQLFormattedError } from 'graphql';

const CODIGOS_ESPERADOS = new Set([
    'BAD_USER_INPUT',
    'NOT_FOUND',
    'UNAUTHENTICATED',
    'FORBIDDEN',
    'TOO_MANY_REQUESTS',
]);

export function formatearError(
    formattedError: GraphQLFormattedError,
    _error: unknown
    ): GraphQLFormattedError {
    const code = formattedError.extensions?.code as string | undefined;

    if (code && CODIGOS_ESPERADOS.has(code)) {
        return {
        message: formattedError.message,
        path: formattedError.path,
        extensions: { code },
        };
    }

    return {
        message: 'Error interno del servidor',
        path: formattedError.path,
        extensions: { code: 'INTERNAL_SERVER_ERROR' },
    };
}