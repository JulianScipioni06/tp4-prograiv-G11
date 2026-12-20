import { defineConfig } from 'vitest/config';

export default defineConfig({
    test: {
        include: ['tests/seguridad-graphql-*.test.ts'],
        fileParallelism: false,
        exclude: [
        'tests/seguridad.test.ts',
        'tests/seguridad-login.test.ts',
        'tests/seguridad-fuerza-bruta.test.ts',
        ],
        environment: 'node',
    },
});
