import { defineConfig } from 'vitest/config';

export default defineConfig({
    test: {
        include: ['tests/graphql/**/*.test.ts'],
        exclude: [
            'tests/auth.test.ts',
            'tests/pedidos.test.ts',
            'tests/productos.test.ts',
            'tests/reportes.test.ts',
            'tests/seguridad.test.ts',
            'tests/seguridad-fuerza-bruta.test.ts',
            'tests/seguridad-graphql-base.test.ts',
            'tests/seguridad-graphql-fallas-29-32.test.ts',
            'tests/seguridad-graphql-limites.test.ts',
            'tests/seguridad-graphql-login-limite.test.ts',
            'tests/seguridad-graphql-produccion.test.ts',
            'tests/seguridad-graphql-utils.ts',
            'tests/seguridad-login.test.ts',
        ],
        environment: 'node',
    },
});