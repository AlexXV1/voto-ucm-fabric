/** Validación y normalización de RUT chileno (formato 12345678-K). */

export function digitoVerificador(cuerpo) {
  let suma = 0;
  let multiplo = 2;
  for (let i = String(cuerpo).length - 1; i >= 0; i -= 1) {
    suma += Number(String(cuerpo)[i]) * multiplo;
    multiplo = multiplo === 7 ? 2 : multiplo + 1;
  }
  const resto = 11 - (suma % 11);
  if (resto === 11) return '0';
  if (resto === 10) return 'K';
  return String(resto);
}

/** Quita puntos y espacios, pasa a mayúscula: "12.345.678-k" → "12345678-K". */
export function normalizarRut(texto) {
  return String(texto ?? '')
    .replace(/[.\s]/g, '')
    .toUpperCase();
}

export function rutValido(texto) {
  const rut = normalizarRut(texto);
  const m = /^(\d{7,8})-([\dK])$/.exec(rut);
  return Boolean(m) && digitoVerificador(m[1]) === m[2];
}
