import type { ApolloServerPlugin } from '@apollo/server';
import type {
  ASTVisitor,
  ArgumentNode,
  DocumentNode,
  FieldNode,
  FragmentDefinitionNode,
  GraphQLFormattedError,
  OperationDefinitionNode,
  ValidationContext,
  ValidationRule,
} from 'graphql';
import { GraphQLError, Kind } from 'graphql';
import { z } from 'zod';

import { ErrorValidacion } from '../validacion';
import type { ContextoGraphQL } from './contexto';

export const LIMITE_ALIAS = 10;
export const LIMITE_PROFUNDIDAD = 6;
export const LIMITE_COSTO = 100;
export const LIMITE_PAGINA = 50;
export const PAGINA_POR_DEFECTO = 20;
export const INTENTOS_LOGIN = 5;
export const VENTANA_LOGIN_MS = 15 * 60 * 1000;

const CODIGOS_ESPERADOS = new Set([
  'BAD_USER_INPUT',
  'NOT_FOUND',
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'TOO_MANY_REQUESTS',
]);

const CODIGOS_VALIDACION_GRAPHQL = new Set([
    'GRAPHQL_VALIDATION_FAILED',
    'GRAPHQL_PARSE_FAILED',
    'BAD_USER_INPUT',
]);

export function formatearError(
    formattedError: GraphQLFormattedError,
    _error: unknown
    ): GraphQLFormattedError {
    const code = formattedError.extensions?.code as string | undefined;

    if (code && CODIGOS_VALIDACION_GRAPHQL.has(code)) {
        return {
        message: formattedError.message,
        path: formattedError.path,
        extensions: { code: 'BAD_USER_INPUT' },
        };
    }

    if (code && CODIGOS_ESPERADOS.has(code)) {
        return {
        message: formattedError.message,
        path: formattedError.path,
        extensions: { code },
        };
    }
/** Construye un error GraphQL con un código admitido por `formatearError`. */
export function errorDeValidacion(mensaje: string): GraphQLError {
  return new GraphQLError(mensaje, { extensions: { code: 'BAD_USER_INPUT' } });
}

export function aErrorGraphQL(error: unknown): GraphQLError {
  if (error instanceof GraphQLError) return error;
  if (error instanceof z.ZodError) {
    const primero = error.issues[0];
    return errorDeValidacion(
      primero ? `Datos inválidos: ${primero.message}` : 'Datos inválidos.'
    );
  }
  if (error instanceof ErrorValidacion) return errorDeValidacion(error.message);
  return new GraphQLError('Ocurrió un error inesperado.', {
    extensions: { code: 'INTERNAL_SERVER_ERROR' },
  });
}

/**
 * Regla de oro: nunca filtrar stack traces ni detalles internos. Sólo se
 * exponen los códigos de la whitelist; cualquier otro se convierte en un
 * INTERNAL_SERVER_ERROR genérico.
 *
 * Apollo 4 sobreescribe `extensions.code` de los errores de validación con
 * GRAPHQL_VALIDATION_FAILED, así que también leemos el validationErrorCode
 * original para recuperar FORBIDDEN / BAD_USER_INPUT cuando corresponde.
 */
export function formatearError(
  formattedError: GraphQLFormattedError,
  error: unknown
): GraphQLFormattedError {
  const original = error as {
    extensions?: { code?: unknown; validationErrorCode?: unknown };
    originalError?: {
      extensions?: { code?: unknown; validationErrorCode?: unknown };
    };
  };
  const extensiones = original.extensions ?? original.originalError?.extensions;
  const originalCode =
    extensiones?.code ?? extensiones?.validationErrorCode;
  const formatted = formattedError.extensions?.code;
  const validation =
    typeof formattedError.extensions?.validationErrorCode === 'string'
      ? formattedError.extensions.validationErrorCode
      : undefined;

  let code: string | undefined;
  if (typeof originalCode === 'string' && CODIGOS_ESPERADOS.has(originalCode)) {
    code = originalCode;
  } else if (typeof formatted === 'string' && CODIGOS_ESPERADOS.has(formatted)) {
    code = formatted;
  }

  /*
   * Apollo sobreescribe `extensions.code` con GRAPHQL_VALIDATION_FAILED en
   * los errores de nuestras reglas; por eso también reconocemos los mensajes
   * propios para devolver el código de la whitelist que corresponde.
   */
  let mensaje = formattedError.message;
  if (
    /tamaño de página|paginación inválida|demasiados alias|profundidad máxima|costo de la consulta/i.test(
      mensaje
    )
  ) {
    code = 'BAD_USER_INPUT';
  } else if (/introspección del esquema está deshabilitada/i.test(mensaje)) {
    code = 'FORBIDDEN';
  } else if (validation === 'INTROSPECTION_DISABLED') {
    code = 'FORBIDDEN';
    mensaje = 'La introspección del esquema está deshabilitada.';
  }

  if (code) {
    return {
      message: mensaje,
      path: formattedError.path,
      locations: formattedError.locations,
      extensions: { code },
    };
  }

  return {
    message: 'Error interno del servidor',
    path: formattedError.path,
    locations: formattedError.locations,
    extensions: { code: 'INTERNAL_SERVER_ERROR' },
  };
}

/** Bloquea `__schema` y `__type` en producción. */
export function reglaSinIntrospeccion(): ValidationRule {
  return (context: ValidationContext): ASTVisitor => ({
    Field(node: FieldNode) {
      if (node.name.value !== '__schema' && node.name.value !== '__type') return;
      context.reportError(
        new GraphQLError('La introspección del esquema está deshabilitada.', {
          nodes: node,
          extensions: { code: 'FORBIDDEN' },
        })
      );
    },
  });
}

interface Seleccion {
  alias?: { value: string };
  kind: string;
  selectionSet?: { selections: ReadonlyArray<unknown> };
  name?: { value: string };
}

function comoSeleccion(valor: unknown): Seleccion | null {
  if (typeof valor !== 'object' || valor === null) return null;
  return valor as Seleccion;
}

/** Cuenta alias (incluye fragmentos) para limitar la complejidad del request. */
export function reglaLimiteAlias(maximo = LIMITE_ALIAS): ValidationRule {
  return (context: ValidationContext): ASTVisitor => {
    const fragmentos = new Map<string, FragmentDefinitionNode>();
    for (const definicion of context.getDocument().definitions) {
      if (definicion.kind === Kind.FRAGMENT_DEFINITION) {
        fragmentos.set(definicion.name.value, definicion);
      }
    }

    function contar(
      selecciones: ReadonlyArray<unknown>,
      vistos: Set<string>
    ): number {
      let total = 0;
      for (const valor of selecciones) {
        const nodo = comoSeleccion(valor);
        if (!nodo) continue;
        if (nodo.alias) total += 1;
        if (nodo.kind === Kind.INLINE_FRAGMENT && nodo.selectionSet) {
          total += contar(nodo.selectionSet.selections, vistos);
        } else if (nodo.kind === Kind.FRAGMENT_SPREAD && nodo.name) {
          const nombre = nodo.name.value;
          if (vistos.has(nombre)) continue;
          vistos.add(nombre);
          const fragmento = fragmentos.get(nombre);
          if (fragmento) {
            total += contar(fragmento.selectionSet.selections, vistos);
          }
        }
      }
      return total;
    }

    for (const definicion of context.getDocument().definitions) {
      if (definicion.kind !== Kind.OPERATION_DEFINITION) continue;
      const operacion = definicion as OperationDefinitionNode;
      if (contar(operacion.selectionSet.selections, new Set<string>()) > maximo) {
        context.reportError(
          new GraphQLError(
            `Demasiados alias en la operación: el máximo es ${maximo}.`,
            { nodes: operacion, extensions: { code: 'BAD_USER_INPUT' } }
          )
        );
      }
    }
    return {};
  };
}

function profundidad(
  selecciones: ReadonlyArray<unknown>,
  actual: number
): number {
  let mayor = actual;
  for (const valor of selecciones) {
    const nodo = comoSeleccion(valor);
    if (nodo?.selectionSet) {
      mayor = Math.max(mayor, profundidad(nodo.selectionSet.selections, actual + 1));
    }
  }
  return mayor;
}

/** Profundidad máxima de la consulta (CA-12). */
export function reglaLimiteProfundidad(
  maximo = LIMITE_PROFUNDIDAD
): ValidationRule {
  return (context: ValidationContext): ASTVisitor => {
    for (const definicion of context.getDocument().definitions) {
      if (definicion.kind !== Kind.OPERATION_DEFINITION) continue;
      const operacion = definicion as OperationDefinitionNode;
      if (profundidad(operacion.selectionSet.selections, 1) > maximo) {
        context.reportError(
          new GraphQLError(
            `La consulta supera la profundidad máxima permitida (${maximo} niveles).`,
            { nodes: operacion, extensions: { code: 'BAD_USER_INPUT' } }
          )
        );
      }
    }
    return {};
  };
}

/** Costo estimado = número de campos selectos por operación (CA-13). */
export function reglaLimiteCosto(maximo = LIMITE_COSTO): ValidationRule {
  return (context: ValidationContext): ASTVisitor => {
    function costo(selecciones: ReadonlyArray<unknown>): number {
      let total = 0;
      for (const valor of selecciones) {
        const nodo = comoSeleccion(valor);
        if (!nodo) continue;
        total += 1;
        if (nodo.selectionSet) total += costo(nodo.selectionSet.selections);
      }
      return total;
    }

    for (const definicion of context.getDocument().definitions) {
      if (definicion.kind !== Kind.OPERATION_DEFINITION) continue;
      const operacion = definicion as OperationDefinitionNode;
      const estimado = costo(operacion.selectionSet.selections);
      if (estimado > maximo) {
        context.reportError(
          new GraphQLError(
            `El costo de la consulta (${estimado}) supera el máximo permitido (${maximo}).`,
            { nodes: operacion, extensions: { code: 'BAD_USER_INPUT' } }
          )
        );
      }
    }
    return {};
  };
}

/** Valida `first` en cualquier campo (incluye campos anidados como Mesa.pedidos). */
export function reglaLimitePaginacion(): ValidationRule {
  return (context: ValidationContext): ASTVisitor => ({
    Argument(node) {
      const valores: Array<{ nombre: string; valor: typeof node.value; nodo: typeof node }> = [];
      if (node.name.value === 'first') {
        valores.push({ nombre: 'first', valor: node.value, nodo: node });
      } else if (node.name.value === 'paginacion' && node.value.kind === Kind.OBJECT) {
        for (const campo of node.value.fields) {
          valores.push({ nombre: campo.name.value, valor: campo.value, nodo: campo as unknown as typeof node });
        }
      }
      for (const item of valores) {
        if (item.nombre !== 'first' || item.valor.kind !== Kind.INT) continue;
        const numero = Number(item.valor.value);
        if (!Number.isInteger(numero) || numero < 1 || numero > LIMITE_PAGINA) {
          context.reportError(
            new GraphQLError(
              `El tamaño de página debe estar entre 1 y ${LIMITE_PAGINA}.`,
              { nodes: item.nodo, extensions: { code: 'BAD_USER_INPUT' } }
            )
          );
        }
      }
    },
  });
}

/** Reglas activadas en todos los entornos. */
export function reglasDeValidacion(produccion: boolean): ValidationRule[] {
  const reglas: ValidationRule[] = [
    reglaLimiteAlias(),
    reglaLimiteProfundidad(),
    reglaLimiteCosto(),
    reglaLimitePaginacion(),
  ];
  if (produccion) reglas.unshift(reglaSinIntrospeccion());
  return reglas;
}

/** Esquema Zod para `PaginacionInput` (CA-14). */
export const esquemaPaginacion = z
  .object({
    first: z.number().int().min(1).max(LIMITE_PAGINA).default(PAGINA_POR_DEFECTO),
    offset: z.number().int().min(0).default(0),
  })
  .strict();

export type PaginacionValidada = z.infer<typeof esquemaPaginacion>;

export function validarPaginacion(valor: unknown): PaginacionValidada {
  const resultado = esquemaPaginacion.safeParse(valor ?? {});
  if (!resultado.success) {
    const issue = resultado.error.issues[0];
    const mensaje = /first|max|too_big/i.test(`${issue?.code} ${String(issue?.path)}`)
      ? `El tamaño de página debe estar entre 1 y ${LIMITE_PAGINA}.`
      : `Paginación inválida: ${issue?.message ?? 'valor incorrecto'}.`;
    throw errorDeValidacion(mensaje);
  }
  return resultado.data;
}

interface IntentoLogin {
  fallos: number;
  ultimo: number;
}

const intentosLogin = new Map<string, IntentoLogin>();

function claveIntento(req: unknown, usuario: string): string {
  const peticion = req as {
    ip?: string;
    socket?: { remoteAddress?: string };
    headers?: Record<string, unknown>;
  };
  const cabecera = peticion.headers?.['x-forwarded-for'];
  const ip =
    peticion.ip ??
    peticion.socket?.remoteAddress ??
    (typeof cabecera === 'string' ? cabecera.split(',')[0]?.trim() : undefined) ??
    'desconocida';
  return `${ip}|${usuario.toLowerCase()}`;
}

function estaBloqueado(intentos: IntentoLogin): boolean {
  return (
    intentos.fallos > INTENTOS_LOGIN &&
    Date.now() - intentos.ultimo < VENTANA_LOGIN_MS
  );
}

/** Verifica el límite antes de validar credenciales. */
export function verificarLimiteLogin(req: unknown, usuario: string): void {
  const intentos = intentosLogin.get(claveIntento(req, usuario));
  if (intentos && estaBloqueado(intentos)) {
    throw new GraphQLError(
      'Demasiados intentos de inicio de sesión. Intentá nuevamente en 15 minutos.',
      { extensions: { code: 'TOO_MANY_REQUESTS' } }
    );
  }
}

/** Reserva un intento antes de autenticar (cuenta también los alias paralelos). */
export function registrarIntentoLogin(req: unknown, usuario: string): void {
  const clave = claveIntento(req, usuario);
  const actual = intentosLogin.get(clave) ?? { fallos: 0, ultimo: 0 };
  const ahora = Date.now();
  const reiniciar = ahora - actual.ultimo >= VENTANA_LOGIN_MS;
  intentosLogin.set(
    clave,
    { fallos: reiniciar ? 1 : actual.fallos + 1, ultimo: ahora }
  );
  verificarLimiteLogin(req, usuario);
}

/** Registra un fallo (el intento ya fue reservado). */
export function registrarFalloLogin(req: unknown, usuario: string): void {
  registrarIntentoLogin(req, usuario);
}

function valorArgumento(
  argumento: ArgumentNode,
  variables: Record<string, unknown> | undefined | null
): string {
  if (argumento.value.kind === Kind.VARIABLE) {
    const valor = variables?.[argumento.value.name.value];
    return typeof valor === 'string' ? valor : '';
  }
  if (argumento.value.kind === Kind.STRING) return argumento.value.value;
  return '';
}

/**
 * Cuenta los intentos de login en la fase de resolución de la operación,
 * antes de ejecutar los resolvers. Así, varios alias de `login` en una sola
 * request cuentan varias veces (GraphQL detiene la ejecución de mutaciones
 * raíz cuando un campo falla, por lo que el resolver no puede hacerlo).
 */
export function pluginLimiteLogin(): ApolloServerPlugin<ContextoGraphQL> {
  return {
    async requestDidStart() {
      return {
        async didResolveOperation({ document, request, contextValue }) {
          const consulta = document as DocumentNode;
          const usuarios: string[] = [];

          function visitar(selecciones: ReadonlyArray<unknown>): void {
            for (const valor of selecciones) {
              if (typeof valor !== 'object' || valor === null) continue;
              const nodo = valor as {
                kind: string;
                name?: { value: string };
                selectionSet?: { selections: ReadonlyArray<unknown> };
                arguments?: ReadonlyArray<ArgumentNode>;
              };
              if (nodo.kind === Kind.FIELD && nodo.name?.value === 'login') {
                const argumento = nodo.arguments?.find(
                  (item) => item.name.value === 'usuario'
                );
                if (argumento) {
                  usuarios.push(
                    valorArgumento(argumento, request.variables ?? undefined)
                  );
                }
              }
              if (nodo.selectionSet) visitar(nodo.selectionSet.selections);
            }
          }

          for (const definicion of consulta.definitions) {
            if (definicion.kind !== Kind.OPERATION_DEFINITION) continue;
            visitar(definicion.selectionSet.selections);
          }

          for (const usuario of usuarios) {
            if (usuario) registrarIntentoLogin(contextValue.req, usuario);
          }
        },
      };
    },
  };
}

/** Un login correcto limpia el contador. */
export function limpiarIntentosLogin(req: unknown, usuario: string): void {
  intentosLogin.delete(claveIntento(req, usuario));
}

/** Sólo para tests: reinicia el contador en memoria. */
export function reiniciarIntentosLogin(): void {
  intentosLogin.clear();
}

/** Autorización en raíz y en campos anidados sensibles. */
export function exigirSesion(
  contexto: { usuario: { rol: string } | null },
  ...roles: string[]
): void {
  if (!contexto.usuario) {
    throw new GraphQLError('Necesitás iniciar sesión.', {
      extensions: { code: 'UNAUTHENTICATED' },
    });
  }
  if (roles.length > 0 && !roles.includes(contexto.usuario.rol)) {
    throw new GraphQLError('No tenés permiso para realizar esta acción.', {
      extensions: { code: 'FORBIDDEN' },
    });
  }
}
