import * as bcrypt from 'bcryptjs';
import * as db from './db';
import { CATALOGO } from './catalogo';
import type { Rol } from './tipos';

interface UsuarioInicial {
  username: string;
  password: string;
  rol: Rol;
  nombre: string;
}

/**
 * Carga los datos iniciales (usuarios y catǭlogo) si la base estǭ vac��a.
 *
 * FALLA �?" Almacenamiento inseguro de credenciales:
 * las contrase��as de los usuarios se guardan en TEXTO PLANO.
 * La correcci��n es hashear con bcrypt + salt por usuario
 * (bcryptjs ya estǭ instalado como dependencia del proyecto).
 */

export const USUARIOS_INICIALES: UsuarioInicial[] = [
  {
    username: 'admin',
    password: process.env.ADMIN_PASSWORD || 'Admin#Origen2026!',
    rol: 'admin',
    nombre: 'Administraci��n',
  },
  {
    username: 'valentina',
    password: 'origen2024',
    rol: 'admin',
    nombre: 'Valentina',
  },
  {
    username: 'barista',
    password: process.env.BARISTA_PASSWORD || 'Barista#Origen2026!',
    rol: 'barista',
    nombre: 'Barista',
  },
  {
    username: 'mozo',
    password: process.env.MOZO_PASSWORD || 'Mozo#Origen2026!',
    rol: 'mozo',
    nombre: 'Mozo de sala',
  },
  {
    username: 'cliente',
    password: process.env.CLIENTE_PASSWORD || 'Cliente#Origen2026!',
    rol: 'cliente',
    nombre: 'Cliente',
  },
];

const NUMEROS_MESA_INICIALES = [1, 2, 3, 4, 5] as const;

async function asegurarSchemaPublico(): Promise<void> {
  try {
    await db.query(`
      CREATE SCHEMA IF NOT EXISTS public;
      GRANT USAGE, CREATE ON SCHEMA public TO CURRENT_USER;
    `);
  } catch (error: unknown) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? (error as { code?: unknown }).code
        : undefined;
    if (code !== '42501') {
      throw error;
    }
  }
}

async function asegurarTablaMesas(): Promise<void> {
  await db.query(`
    CREATE TABLE IF NOT EXISTS mesas (
      id SERIAL PRIMARY KEY,
      numero INTEGER NOT NULL UNIQUE
    )
  `);
}

async function sembrarUsuariosIniciales(): Promise<void> {
  for (const usuario of USUARIOS_INICIALES) {
    const hash = await bcrypt.hash(usuario.password, 10);
    await db.query(
      `INSERT INTO usuarios (username, password, rol, nombre)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (username) DO NOTHING`,
      [usuario.username, hash, usuario.rol, usuario.nombre]
    );
  }
}

async function sembrarCatalogoInicial(): Promise<void> {
  for (const producto of CATALOGO) {
    await db.query(
      `INSERT INTO productos (nombre, tipo, variedad, tamano, gramos, precio_base, precio_por_gramo, descripcion)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (nombre) DO NOTHING`,
      [
        producto.nombre,
        producto.tipo,
        producto.variedad,
        producto.tamano,
        producto.gramos,
        producto.precio_base,
        producto.precio_por_gramo,
        producto.descripcion,
      ]
    );
  }
}

async function sembrarMesasIniciales(): Promise<void> {
  for (const numero of NUMEROS_MESA_INICIALES) {
    await db.query(
      'INSERT INTO mesas (numero) VALUES ($1) ON CONFLICT (numero) DO NOTHING',
      [numero]
    );
  }
}

export async function inicializarBase(): Promise<void> {
  await asegurarSchemaPublico();
  await asegurarTablaMesas();
  await sembrarUsuariosIniciales();
  await sembrarCatalogoInicial();
  await sembrarMesasIniciales();
}
