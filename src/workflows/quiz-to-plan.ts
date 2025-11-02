/**
 * Workflow 2: Quiz Submission → Study Plan
 * 
 * This orchestrates:
 * 1. Receive quiz answers
 * 2. Calculate score and identify weak/strong subjects
 * 3. Generate personalized study plan
 * 4. Return plan to user
 */

import { v4 as uuidv4 } from 'uuid';
import logger from '../utils/logger';

export interface QuizSubmissionRequest {
  user_id: string;
  quiz_id: string;
  answers: Record<string, string>; // question_number → answer (א/ב/ג/ד)
  quiz_data: any; // Original quiz with correct answers
  time_available: number;
  additional_params?: {
    learning_style?: string;
    goals?: string;
  };
}

export interface WorkflowState {
  workflow_id: string;
  user_id: string;
  status: 'processing' | 'completed' | 'failed';
  current_step: string;
  quiz_results?: any;
  study_plan?: any;
  error?: string;
  created_at: string;
  updated_at: string;
}

export class QuizToPlanWorkflow {
  private messageBroker: any;
  private workflowStates: Map<string, WorkflowState> = new Map();
  
  constructor(messageBroker: any) {
    this.messageBroker = messageBroker;
    this.setupEventListeners();
  }
  
  /**
   * Setup event listeners
   */
  private setupEventListeners() {
    // Listen for study plan completion
    this.messageBroker.subscribe('study_plan.creation.completed', async (event: any) => {
      await this.handlePlanComplete(event);
    });
    
    // Listen for failures
    this.messageBroker.subscribe('study_plan.creation.failed', async (event: any) => {
      await this.handleWorkflowFailure(event);
    });
  }
  
  /**
   * Start the workflow
   */
  async start(request: QuizSubmissionRequest): Promise<string> {
    const workflowId = uuidv4();
    
    logger.info(`Started quiz-to-plan workflow: ${workflowId}`);
    
    // Calculate quiz results
    const quizResults = this.calculateQuizResults(request);
    
    // Create workflow state
    const state: WorkflowState = {
      workflow_id: workflowId,
      user_id: request.user_id,
      status: 'processing',
      current_step: 'creating_study_plan',
      quiz_results: quizResults,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };
    
    this.workflowStates.set(workflowId, state);
    
    // Publish study plan creation event
    await this.messageBroker.publish('study_plan.creation.requested', {
      event_id: uuidv4(),
      workflow_id: workflowId,
      user_id: request.user_id,
      quiz_results: quizResults,
      time_available: request.time_available,
      additional_params: request.additional_params || {}
    });
    
    return workflowId;
  }
  
  /**
   * Calculate quiz results from answers
   */
  private calculateQuizResults(request: QuizSubmissionRequest): any {
    const { answers, quiz_data } = request;
    const questions = quiz_data.questions || [];
    
    let correctCount = 0;
    const subjectScores: Record<string, { correct: number; total: number }> = {};
    const weakSubjects: string[] = [];
    const strongSubjects: string[] = [];
    
    // Calculate scores
    for (const question of questions) {
      const questionNum = question.question_number.toString();
      const userAnswer = answers[questionNum];
      const correctAnswer = question.correct_answer;
      const isCorrect = userAnswer === correctAnswer;
      
      if (isCorrect) correctCount++;
      
      // Track by subject
      const subjectKey = `${question.category} - ${question.subtopic}`;
      if (!subjectScores[subjectKey]) {
        subjectScores[subjectKey] = { correct: 0, total: 0 };
      }
      subjectScores[subjectKey].total++;
      if (isCorrect) subjectScores[subjectKey].correct++;
    }
    
    // Identify weak and strong subjects
    for (const [subject, scores] of Object.entries(subjectScores)) {
      const percentage = (scores.correct / scores.total) * 100;
      
      if (percentage < 60) {
        weakSubjects.push(subject);
      } else if (percentage >= 80) {
        strongSubjects.push(subject);
      }
    }
    
    const totalScore = questions.length > 0
      ? Math.round((correctCount / questions.length) * 100)
      : 0;
    
    return {
      quiz_id: request.quiz_id,
      total_score: totalScore,
      correct_answers: correctCount,
      total_questions: questions.length,
      weak_subjects: weakSubjects,
      strong_subjects: strongSubjects,
      subject_scores: subjectScores,
      answers_detail: this.getAnswersDetail(questions, answers)
    };
  }
  
  /**
   * Get detailed answer information
   */
  private getAnswersDetail(questions: any[], answers: Record<string, string>): any[] {
    return questions.map(q => ({
      question_number: q.question_number,
      subject: `${q.category} - ${q.subtopic}`,
      user_answer: answers[q.question_number.toString()],
      correct_answer: q.correct_answer,
      is_correct: answers[q.question_number.toString()] === q.correct_answer
    }));
  }
  
  /**
   * Handle study plan completion
   */
  private async handlePlanComplete(event: any) {
    const workflowId = event.workflow_id || event.correlation_id;
    const state = this.workflowStates.get(workflowId);
    
    if (!state) {
      logger.warn(`No workflow found for: ${workflowId}`);
      return;
    }
    
    logger.info(`Study plan complete for workflow: ${workflowId}`);
    
    // Update state
    state.study_plan = event.study_plan;
    state.status = 'completed';
    state.current_step = 'completed';
    state.updated_at = new Date().toISOString();
  }
  
  /**
   * Handle workflow failure
   */
  private async handleWorkflowFailure(event: any) {
    const workflowId = event.workflow_id || event.correlation_id;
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
}

