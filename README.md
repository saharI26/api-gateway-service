# API Gateway Service

Node.js/TypeScript API Gateway that provides REST endpoints for the frontend and orchestrates microservices via message broker.

## Responsibilities

- REST API endpoints for frontend
- File upload handling
- Event publishing to RabbitMQ
- Workflow orchestration (analyze-and-quiz, quiz-to-plan)
- Status tracking for async operations

## Endpoints

### Health Check
- `GET /health` - Service health and RabbitMQ connection status

### Utility Endpoints
- `POST /api/analyze-material` - Upload file for analysis
- `POST /api/generate-quiz` - Generate quiz from subjects
- `POST /api/create-study-plan` - Create study plan from quiz results
- `GET /api/status/:event_id` - Check status of async operation

### Workflow Endpoints
- `POST /api/workflow/analyze-and-quiz` - Upload file → Analyze → Generate quiz
- `POST /api/workflow/quiz-to-plan` - Submit quiz → Create study plan
- `GET /api/workflow/status/:workflow_id` - Check workflow status

## Setup

1. **Install dependencies:**
```bash
npm install
```

2. **Build TypeScript:**
```bash
npm run build
```

3. **Configure environment:**
```bash
cp .env.example .env
# Edit .env with RabbitMQ settings
```

## Running

### Local Development
```bash
npm run dev
# or
ts-node src/index.ts
```

### Docker
```bash
docker build -t api-gateway .
docker run -p 3000:3000 --env-file .env api-gateway
```

### Production
```bash
npm run build
node dist/index.js
```

## Dependencies

- **Express** - Web framework
- **RabbitMQ (amqplib)** - Message broker client
- **Multer** - File upload handling
- **TypeScript** - Type safety

## Environment Variables

```bash
PORT=3000
RABBITMQ_HOST=localhost
RABBITMQ_PORT=5672
RABBITMQ_USER=guest
RABBITMQ_PASS=guest
NODE_ENV=production
```

## Architecture

```
Frontend → API Gateway (HTTP) → RabbitMQ (Events) → Microservices
```

## Repository Structure

```
api-gateway-service/
├── src/
│   ├── index.ts                # Main entry point
│   ├── messagebroker/
│   │   └── rabbitmq.ts         # RabbitMQ client
│   ├── routes/
│   │   └── workflows.ts        # Workflow endpoints
│   ├── workflows/
│   │   ├── analyze-and-quiz.ts # Workflow 1 orchestrator
│   │   └── quiz-to-plan.ts     # Workflow 2 orchestrator
│   └── utils/
│       └── logger.ts           # Logging utility
├── Dockerfile
├── package.json
├── tsconfig.json
└── README.md
```
