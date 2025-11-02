/**
 * RabbitMQ Client for API Gateway
 * Simplified version with proper typing
 */

import * as amqp from 'amqplib';
import logger from '../utils/logger';

export interface MessageBrokerConfig {
  host: string;
  port: number;
  username: string;
  password: string;
  exchangeName: string;
}

export class RabbitMQClient {
  private connection: any = null;
  private channel: any = null;
  private config: MessageBrokerConfig;
  
  constructor(config: MessageBrokerConfig) {
    this.config = config;
  }
  
  async connect(): Promise<void> {
    try {
      const url = `amqp://${this.config.username}:${this.config.password}@${this.config.host}:${this.config.port}/`;
      
      this.connection = await amqp.connect(url);
      this.channel = await this.connection.createChannel();
      
      await this.channel.assertExchange(
        this.config.exchangeName,
        'topic',
        { durable: true }
      );
      
      logger.info(`Connected to RabbitMQ at ${this.config.host}:${this.config.port}`);
    } catch (error) {
      logger.error('Failed to connect to RabbitMQ:', error);
      throw new Error(`RabbitMQ connection failed`);
    }
  }
  
  async publish(topic: string, message: Record<string, any>): Promise<boolean> {
    try {
      if (!this.channel) {
        throw new Error('Not connected to RabbitMQ');
      }
      
      const messageBuffer = Buffer.from(JSON.stringify(message), 'utf-8');
      
      this.channel.publish(
        this.config.exchangeName,
        topic,
        messageBuffer,
        { contentType: 'application/json', persistent: true }
      );
      
      logger.info(`Published message to topic: ${topic}`);
      return true;
    } catch (error) {
      logger.error(`Failed to publish to ${topic}:`, error);
      return false;
    }
  }
  
  async subscribe(topic: string, callback: (message: any) => Promise<void>): Promise<void> {
    try {
      if (!this.channel) {
        throw new Error('Not connected to RabbitMQ');
      }
      
      const queue = await this.channel.assertQueue(`queue_${topic}`, { durable: true });
      await this.channel.bindQueue(queue.queue, this.config.exchangeName, topic);
      
      logger.info(`Subscribed to topic: ${topic}`);
      
      this.channel.consume(queue.queue, async (msg: any) => {
        if (msg) {
          try {
            const content = JSON.parse(msg.content.toString());
            await callback(content);
            this.channel.ack(msg);
          } catch (error) {
            logger.error('Error processing message:', error);
            this.channel.nack(msg, false, false);
          }
        }
      });
    } catch (error) {
      logger.error(`Failed to subscribe to ${topic}:`, error);
      throw error;
    }
  }
  
  async disconnect(): Promise<void> {
    try {
      if (this.channel) await this.channel.close();
      if (this.connection) await this.connection.close();
      logger.info('Disconnected from RabbitMQ');
    } catch (error) {
      logger.error('Error disconnecting:', error);
    }
  }
  
  async healthCheck(): Promise<boolean> {
    return !!(this.connection && this.channel);
  }
}
