/**
 * Workflow API Routes
 * 
 * Orchestrates multi-step workflows that chain services together:
 * - Workflow 1: Upload file → Analyze → Generate quiz
 * - Workflow 2: Submit quiz → Calculate score → Generate study plan
 */

import { Router, Request, Response } from 'express';
import multer from 'multer';
import { AnalyzeAndQuizWorkflow } from '../workflows/analyze-and-quiz';
import { QuizToPlanWorkflow } from '../workflows/quiz-to-plan';
import logger from '../utils/logger';

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

// Workflow orchestrators (initialized in index.ts)
export let analyzeQuizWorkflow: AnalyzeAndQuizWorkflow;
export let quizPlanWorkflow: QuizToPlanWorkflow;

export function initializeWorkflows(messageBroker: any) {
  analyzeQuizWorkflow = new AnalyzeAndQuizWorkflow(messageBroker);
  quizPlanWorkflow = new QuizToPlanWorkflow(messageBroker);
  logger.info('Workflows initialized');
}

// ============================================
// WORKFLOW 1: Analyze Material → Level Quiz
// ============================================

router.post('/analyze-and-quiz', upload.single('file'), async (req: Request, res: Response) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        error: 'No file uploaded'
      });
    }
    
    const userId = req.body.user_id || 'anonymous';
    const numQuestionsPerSubject = parseInt(req.body.num_questions_per_subject || '3');
    const difficulty = req.body.difficulty || 'medium';
    
    logger.info(`Starting analyze-and-quiz workflow for user: ${userId}`);
    
    // Convert file to base64
    const fileBase64 = req.file.buffer.toString('base64');
    
    // Start workflow
    const workflowId = await analyzeQuizWorkflow.start({
      user_id: userId,
      file_content_base64: fileBase64,
      filename: req.file.originalname,
      num_questions_per_subject: numQuestionsPerSubject,
      difficulty: difficulty as 'easy' | 'medium' | 'hard'
    });
    
    res.json({
      success: true,
      workflow_id: workflowId,
      message: 'Analysis started. Quiz will be generated automatically.',
      status_check: `/api/workflow/status/${workflowId}`
    });
    
  } catch (error) {
    logger.error('Error in analyze-and-quiz workflow:', error);
    res.status(500).json({
      success: false,
      error: 'Internal server error'
    });
  }
});

// ============================================
// WORKFLOW 2: Submit Quiz → Study Plan
// ============================================

router.post('/quiz-to-plan', async (req: Request, res: Response) => {
  try {
    const { quiz_id, quiz_data, answers, time_available, additional_params, user_id } = req.body;
    
    // Validate input
    if (!quiz_id || !quiz_data || !answers) {
      return res.status(400).json({
        success: false,
        error: 'quiz_id, quiz_data, and answers are required'
      });
    }
    
    if (!time_available || time_available <= 0) {
      return res.status(400).json({
        success: false,
        error: 'time_available must be a positive number'
      });
    }
    
    logger.info(`Starting quiz-to-plan workflow for quiz: ${quiz_id}`);
    
    // Start workflow
    const workflowId = await quizPlanWorkflow.start({
      user_id: user_id || 'anonymous',
      quiz_id,
      quiz_data,
      answers,
      time_available,
      additional_params
    });
    
    res.json({
      success: true,
      workflow_id: workflowId,
      message: 'Quiz submitted. Study plan is being created.',
      status_check: `/api/workflow/status/${workflowId}`
    });
    
  } catch (error) {
    logger.error('Error in quiz-to-plan workflow:', error);
    res.status(500).json({
      success: false,
      error: 'Internal server error'
    });
  }
});

// ============================================
// WORKFLOW STATUS CHECK
// ============================================

router.get('/status/:workflow_id', (req: Request, res: Response) => {
  try {
    const { workflow_id } = req.params;
    
    // Check in both workflows
    let status = analyzeQuizWorkflow.getStatus(workflow_id);
    if (!status) {
      status = quizPlanWorkflow.getStatus(workflow_id);
    }
    
    if (!status) {
      return res.status(404).json({
        success: false,
        error: 'Workflow not found'
      });
    }
    
    res.json(status);
    
  } catch (error) {
    logger.error('Error getting workflow status:', error);
    res.status(500).json({
      success: false,
      error: 'Internal server error'
    });
  }
});

export default router;

