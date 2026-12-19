import type { Resolvers } from '../generated/types';
import { catalogoResolvers } from './catalogo.resolver';
import { sesionResolvers } from './sesion.resolver';

export const resolvers: Resolvers = {
  ...catalogoResolvers,
  ...sesionResolvers,
  Query: {
    ...catalogoResolvers.Query,
    ...sesionResolvers.Query,
  },
  Mutation: {
    ...sesionResolvers.Mutation,
  },
};
