/**
 * Workflow 1: Analyze Material → Generate Level Quiz
 * 
 * This orchestrates the complete flow:
 * 1. Upload file → analyze subjects
 * 2. For each subject → get/generate questions  
 * 3. Combine into level quiz
 * 4. Return quiz to user
 */

import { v4 as uuidv4 } from 'uuid';
import logger from '../utils/logger';

export interface AnalyzeAndQuizRequest {
  user_id: string;
  file_content_base64: string;
  filename: string;
  num_questions_per_subject?: number;
  difficulty?: 'easy' | 'medium' | 'hard';
}

export interface WorkflowState {
  workflow_id: string;
  user_id: string;
  status: 'processing' | 'completed' | 'failed';
  current_step: string;
  matched_subjects?: any[];
  quiz?: any;
  error?: string;
  created_at: string;
  updated_at: string;
}

export class AnalyzeAndQuizWorkflow {
  private messageBroker: any;
  private workflowStates: Map<string, WorkflowState> = new Map();
  
  constructor(messageBroker: any) {
    this.messageBroker = messageBroker;
    this.setupEventListeners();
  }
  
  /**
   * Setup listeners for workflow events
   */
  private setupEventListeners() {
    // Listen for analysis completion
    this.messageBroker.subscribe('material.analysis.completed', async (event: any) => {
      await this.handleAnalysisComplete(event);
    });
    
    // Listen for quiz generation completion
    this.messageBroker.subscribe('quiz.generation.completed', async (event: any) => {
      await this.handleQuizComplete(event);
    });
    
    // Listen for failures
    this.messageBroker.subscribe('material.analysis.failed', async (event: any) => {
      await this.handleWorkflowFailure(event);
    });
    
    this.messageBroker.subscribe('quiz.generation.failed', async (event: any) => {
      await this.handleWorkflowFailure(event);
    });
  }
  
  /**
   * Start the workflow
   */
  async start(request: AnalyzeAndQuizRequest): Promise<string> {
    const workflowId = uuidv4();
    
    // Create workflow state
    const state: WorkflowState = {
      workflow_id: workflowId,
      user_id: request.user_id,
      status: 'processing',
      current_step: 'analyzing_material',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };
    
    this.workflowStates.set(workflowId, state);
    
    logger.info(`Started workflow: ${workflowId}`);
    
    // Publish analyze material event
    await this.messageBroker.publish('material.analyze.requested', {
      event_id: workflowId,
      user_id: request.user_id,
      file_content_base64: request.file_content_base64,
      filename: request.filename,
      workflow_id: workflowId,
      num_questions_per_subject: request.num_questions_per_subject || 3,
      difficulty: request.difficulty || 'medium'
    });
    
    return workflowId;
  }
  
  /**
   * Handle analysis completion → trigger quiz generation
   */
  private async handleAnalysisComplete(event: any) {
    const workflowId = event.workflow_id || event.event_id;
    const state = this.workflowStates.get(workflowId);
    
    if (!state) {
      logger.warn(`No workflow found for: ${workflowId}`);
      return;
    }
    
    logger.info(`Analysis complete for workflow: ${workflowId}`);
    
    // Update state
    state.matched_subjects = event.matched_subjects;
    state.current_step = 'generating_quiz';
    state.updated_at = new Date().toISOString();
    
    // Extract subjects for quiz
    const subjects = event.matched_subjects.map((s: any) => 
      `${s.category} - ${s.subtopic}`
    );
    
    if (subjects.length === 0) {
      state.status = 'failed';
      state.error = 'No subjects found in material';
      return;
    }
    
    // Publish quiz generation event
    await this.messageBroker.publish('quiz.generation.requested', {
      event_id: uuidv4(),
      workflow_id: workflowId,
      user_id: state.user_id,
      subjects: subjects,
      num_questions: subjects.length * 3, // 3 questions per subject
      difficulty: 'medium',
      use_database: true // Flag to use DB questions if available
    });
  }
  
  /**
   * Handle quiz generation completion → workflow complete
   */
  private async handleQuizComplete(event: any) {
    const workflowId = event.workflow_id || event.correlation_id;
    const state = this.workflowStates.get(workflowId);
    
    if (!state) {
      logger.warn(`No workflow found for: ${workflowId}`);
      return;
    }
    
    logger.info(`Quiz generation complete for workflow: ${workflowId}`);
    
    // Update state
    state.quiz = event.quiz;
    state.status = 'completed';
    state.current_step = 'completed';
    state.updated_at = new Date().toISOString();
  }
  
  /**
   * Handle workflow failure
   */
  private async handleWorkflowFailure(event: any) {
    const workflowId = event.workflow_id || event.correlation_id || event.event_id;
    const state = this.workflowStates.get(workflowId);
    
    if (!state) {
      return;
    }
    
    logger.error(`Workflow failed: ${workflowId} - ${event.error}`);
    
    state.status = 'failed';
    state.error = event.error;
    state.updated_at = new Date().toISOString();
  }
  
  /**
   * Get workflow status
   */
  getStatus(workflowId: string): WorkflowState | null {
    return this.workflowStates.get(workflowId) || null;
  }
  
  /**
   * Clean up old workflows (call periodically)
   */
  cleanup(olderThanHours: number = 24) {
    const cutoff = Date.now() - (olderThanHours * 60 * 60 * 1000);
    
    for (const [id, state] of this.workflowStates.entries()) {
      const updated = new Date(state.updated_at).getTime();
      if (updated < cutoff) {
        this.workflowStates.delete(id);
      }
    }
  }
}

