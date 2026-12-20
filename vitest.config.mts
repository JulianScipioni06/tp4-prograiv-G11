import { defineConfig } from 'vitest/config';

export default defineConfig({
    test: {
        include: ['tests/graphql/**/*.test.ts'],
        fileParallelism: false,
        exclude: [
            'tests/auth.test.ts',
            'tests/pedidos.test.ts',
            'tests/productos.test.ts',
            'tests/reportes.test.ts',
            'tests/seguridad.test.ts',
            'tests/seguridad-login.test.ts',
            'tests/seguridad-fuerza-bruta.test.ts',
        ],
        environment: 'node',
    },
});