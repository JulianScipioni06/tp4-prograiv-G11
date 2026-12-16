import { describe, it, expect } from 'vitest';
import { ejecutarGraphQL } from '../helpers';

describe('Setup inicial GraphQL', () => {
    it('responde query yo como null cuando no hay sesión', async () => {
        const res = await ejecutarGraphQL<{ yo: null }>('query Yo { yo { id } }');
        expect(res.status).toBe(200);
        expect(res.body.errors).toBeUndefined();
        expect(res.body.data?.yo).toBeNull();
    });
});