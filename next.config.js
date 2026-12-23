/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  compress: true,
  // html2pdf.js trae html2canvas, que falla con los colores lab()/oklch() de Tailwind 4.
  turbopack: { resolveAlias: { html2canvas: './lib/html2canvas-compat.ts' } },
  experimental: {
    // Reduce el JS de iconos: importa solo los iconos usados por archivo
    optimizePackageImports: ['lucide-react'],
  },
}

module.exports = nextConfig
