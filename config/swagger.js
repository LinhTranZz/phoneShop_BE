// config/swagger.js
import swaggerJSDoc from 'swagger-jsdoc';
import swaggerUi from 'swagger-ui-express';

const options = {
  definition: {
    openapi: '3.0.3',
    info: {
      title: 'Phone Shop API',
      version: '1.0.0',
      description: 'REST API cho website bán điện thoại (Node.js + SQL Server)',
      contact: {
        name: 'Admin',
        email: 'admin@gmail.com',
      },
    },
    servers: [
      { url: 'http://localhost:5000', description: 'Local dev server' },
    ],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
        },
      },
    },
    security: [{ bearerAuth: [] }],
  },

  // Nơi quét các route có comment @swagger
  apis: ['./routes/*.js'],
};

const swaggerSpec = swaggerJSDoc(options);

export function setupSwagger(app) {
  app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec));
  console.log('📘 Swagger docs running at: http://localhost:5000/api-docs');
}
