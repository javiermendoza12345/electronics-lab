#!/usr/bin/env node
// Escribe el número de versión de la aplicación (ver frontend/build/releases.ts).
import { readReleases } from '../frontend/build/releases.ts';

console.log(readReleases()[0].version);
