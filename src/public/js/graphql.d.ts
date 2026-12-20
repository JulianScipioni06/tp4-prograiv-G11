export type GraphQLConsultar = <T = unknown>(
  operacion: string,
  variables?: Record<string, unknown>
) => Promise<T>;

export declare function consultar<T = unknown>(
  operacion: string,
  variables?: Record<string, unknown>
): Promise<T>;
