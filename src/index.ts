/**
 * API Gateway - Entry Point
 * 
 * Node.js/TypeScript API Gateway that publishes events to microservices.
 * Provides REST API endpoints for the frontend and handles async responses.
 */

import express, { Express, Request, Response, NextFunction } from 'express';
import cors from 'cors';
import multer from 'multer';
import dotenv from 'dotenv';
import { v4 as uuidv4 } from 'uuid';
import logger from './utils/logger';
import { RabbitMQClient } from './messagebroker/rabbitmq';
import workflowRoutes, { initializeWorkflows } from './routes/workflows';

// Load environment variables
dotenv.config();

const app: Express = express();
const PORT = process.env.PORT || 3000;

// Configure multer for file uploads (in-memory storage)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 10 * 1024 * 1024 // 10MB limit
  }
});

// Initialize message broker
const broker = new RabbitMQClient({
  host: process.env.RABBITMQ_HOST || 'localhost',
  port: parseInt(process.env.RABBITMQ_PORT || '5672'),
  username: process.env.RABBITMQ_USER || 'guest',
  password: process.env.RABBITMQ_PASS || 'guest',
  exchangeName: 'exam_analyzer'
});

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Request logging middleware
app.use((req: Request, res: Response, next: NextFunction) => {
  logger.info(`${req.method} ${req.path}`);
  next();
});

// ============================================
// HEALTH CHECK
// ============================================

app.get('/health', async (req: Request, res: Response) => {
  const brokerHealthy = await broker.healthCheck();
  
  res.json({
    status: brokerHealthy ? 'healthy' : 'degraded',
    service: 'api-gateway',
    version: '1.0.0',
    broker: brokerHealthy ? 'connected' : 'disconnected'
  });
});

// ============================================
// UTILITY 1: ANALYZE MATERIAL
// ============================================

app.post('/api/analyze-material', upload.single('file'), async (req: Request, res: Response) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        error: 'No file uploaded'
      });
    }
    
    const eventId = uuidv4();
    const userId = req.body.user_id || 'anonymous';
    
    logger.info(`Publishing analyze request: ${eventId}`);
    
    // Convert file to base64 for message
    const fileBase64 = req.file.buffer.toString('base64');
    
    // Publish event
    await broker.publish('material.analyze.requested', {
      event_id: eventId,
      user_id: userId,
      file_content_base64: fileBase64,
      filename: req.file.originalname,
      timestamp: new Date().toISOString()
    });
    
    // Return immediately (async processing)
    res.json({
      success: true,
      message: 'Analysis started',
      event_id: eventId,
      status_check: `/api/status/${eventId}`
    });
    
  } catch (error) {
    logger.error('Error in analyze-material:', error);
    res.status(500).json({
      success: false,
      error: 'Internal server error'
    });
  }
});

// ============================================
// UTILITY 2: GENERATE QUIZ
// ============================================

app.post('/api/generate-quiz', async (req: Request, res: Response) => {
  try {
    const { subjects, num_questions = 10, difficulty = 'medium' } = req.body;
    
    if (!subjects || !Array.isArray(subjects) || subjects.length === 0) {
      return res.status(400).json({
        success: false,
        error: 'subjects array is required and cannot be empty'
      });
    }
    
    const eventId = uuidv4();
    const userId = req.body.user_id || 'anonymous';
    
    logger.info(`Publishing quiz generation request: ${eventId}`);
    
    // Publish event
    await broker.publish('quiz.generation.requested', {
      event_id: eventId,
      user_id: userId,
      subjects,
      num_questions,
      difficulty,
      timestamp: new Date().toISOString()
    });
    
    // Return immediately (async processing)
    res.json({
      success: true,
      message: 'Quiz generation started',
      event_id: eventId,
      status_check: `/api/status/${eventId}`
    });
    
  } catch (error) {
    logger.error('Error in generate-quiz:', error);
    res.status(500).json({
      success: false,
      error: 'Internal server error'
    });
  }
});

// ============================================
// UTILITY 3: CREATE STUDY PLAN
// ============================================

app.post('/api/create-study-plan', async (req: Request, res: Response) => {
  try {
    const { quiz_results, time_available, additional_params = {} } = req.body;
    
    if (!quiz_results) {
      return res.status(400).json({
        success: false,
        error: 'quiz_results is required'
      });
    }
    
    if (!time_available || time_available <= 0) {
      return res.status(400).json({
        success: false,
        error: 'time_available must be a positive number'
      });
    }
    
    const eventId = uuidv4();
    const userId = req.body.user_id || 'anonymous';
    
    logger.info(`Publishing study plan creation request: ${eventId}`);
    
    // Publish event
    await broker.publish('study_plan.creation.requested', {
      event_id: eventId,
      user_id: userId,
      quiz_results,
      time_available,
      additional_params,
      timestamp: new Date().toISOString()
    });
    
    // Return immediately (async processing)
    res.json({
      success: true,
      message: 'Study plan creation started',
      event_id: eventId,
      status_check: `/api/status/${eventId}`
    });
    
  } catch (error) {
    logger.error('Error in create-study-plan:', error);
    res.status(500).json({
      success: false,
      error: 'Internal server error'
    });
  }
});

// ============================================
// STATUS CHECK (for async results)
// ============================================

// In-memory store for completed events (use Redis in production)
const completedEvents: Map<string, any> = new Map();

app.get('/api/status/:event_id', (req: Request, res: Response) => {
  const eventId = req.params.event_id;
  
  const result = completedEvents.get(eventId);
  
  if (result) {
    res.json({
      status: 'completed',
      result
    });
  } else {
    res.json({
      status: 'processing',
      message: 'Event is still being processed'
    });
  }
});

// ============================================
// ERROR HANDLING
// ============================================

app.use((err: Error, req: Request, res: Response, next: NextFunction) => {
  logger.error('Unhandled error:', err);
  res.status(500).json({
    success: false,
    error: 'Internal server error'
  });
});

// ============================================
// STARTUP
// ============================================

async function startServer() {
  try {
    // Connect to message broker
    await broker.connect();
    logger.info('Message broker connected');
    
    // Initialize workflow orchestrators
    initializeWorkflows(broker);
    logger.info('Workflow orchestrators initialized');
    
    // Mount workflow routes
    app.use('/api/workflow', workflowRoutes);
    logger.info('Workflow routes mounted');
    
    // Subscribe to completion events (for backward compatibility)
    await broker.subscribe('material.analysis.completed', async (message) => {
      logger.info(`Received material analysis completion: ${message.correlation_id}`);
      completedEvents.set(message.correlation_id, message);
    });
    
    await broker.subscribe('quiz.generation.completed', async (message) => {
      logger.info(`Received quiz generation completion: ${message.correlation_id}`);
      completedEvents.set(message.correlation_id, message);
    });
    
    await broker.subscribe('study_plan.creation.completed', async (message) => {
      logger.info(`Received study plan completion: ${message.correlation_id}`);
      completedEvents.set(message.correlation_id, message);
    });
    
    // Start Express server
    app.listen(PORT, () => {
      logger.info(`API Gateway running on port ${PORT}`);
      logger.info(`Health check: http://localhost:${PORT}/health`);
      logger.info(`Workflow endpoints: http://localhost:${PORT}/api/workflow/*`);
    });
    
  } catch (error) {
    logger.error('Failed to start server:', error);
    process.exit(1);
  }
}

// Handle graceful shutdown
process.on('SIGINT', async () => {
  logger.info('Shutting down...');
  await broker.disconnect();
  process.exit(0);
});

// Start the server
startServer();

export default app;

