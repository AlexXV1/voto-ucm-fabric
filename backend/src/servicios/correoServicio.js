/**
 * Envío de correos (nodemailer + SMTP).
 * En desarrollo el SMTP es Mailpit (docker-compose): atrapa los correos y los muestra
 * en http://localhost:8025, sin entregarlos a nadie. En producción se configura el
 * SMTP institucional con las variables SMTP_* de backend/.env.
 */
import nodemailer from 'nodemailer';
import { config } from '../config/entorno.js';

let transporte = null;

function obtenerTransporte() {
  if (!transporte) {
    transporte = nodemailer.createTransport({
      host: config.SMTP_HOST,
      port: config.SMTP_PUERTO,
      secure: config.SMTP_SEGURO === 'true',
      auth: config.SMTP_USUARIO ? { user: config.SMTP_USUARIO, pass: config.SMTP_CLAVE } : undefined,
      connectionTimeout: 5000,
      greetingTimeout: 5000,
      socketTimeout: 10000,
    });
  }
  return transporte;
}

export async function enviarCorreo({ para, asunto, texto, html }) {
  await obtenerTransporte().sendMail({ from: config.CORREO_REMITENTE, to: para, subject: asunto, text: texto, html });
}

const escapar = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Correo con el código de verificación de la cuenta. */
export function mensajeCodigo({ nombre, codigo, minutos }) {
  const asunto = `Su código de verificación de Voto UCM: ${codigo}`;
  const texto = [
    `Hola, ${nombre}:`,
    '',
    `Su código para activar su cuenta de votación es ${codigo}.`,
    `Vence en ${minutos} minutos y solo se puede usar una vez.`,
    '',
    'Si usted no lo solicitó, ignore este correo: sin este código nadie puede activar ni cambiar su cuenta.',
    '',
    'Comité Electoral UCM',
  ].join('\n');
  const html = `<div style="font-family:Arial,sans-serif;color:#1c2b4a;max-width:520px">
  <p>Hola, ${escapar(nombre)}:</p>
  <p>Su código para activar su cuenta de votación es:</p>
  <p style="font-size:32px;font-weight:bold;letter-spacing:6px;margin:16px 0">${escapar(codigo)}</p>
  <p>Vence en ${minutos} minutos y solo se puede usar una vez.</p>
  <p style="color:#545b66">Si usted no lo solicitó, ignore este correo: sin este código nadie puede activar ni cambiar su cuenta.</p>
  <p>Comité Electoral UCM</p>
</div>`;
  return { asunto, texto, html };
}
