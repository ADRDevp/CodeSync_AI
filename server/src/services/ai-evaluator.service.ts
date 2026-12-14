import { codeEvaluationResultSchema, type CodeEvaluationResult } from '@codesync/shared';
import { GoogleGenAI, Type, type Schema } from '@google/genai';
import { env } from '../config/env.js';
import { AppError } from '../utils/errors.js';

const AI_EVALUATION_TIMEOUT_MS = 25_000;
const MAX_CODE_LENGTH = 50_000;

const evaluationResponseSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    timeComplexity: {
      type: Type.STRING,
      description: 'Big-O time complexity of the submitted solution (e.g. O(n), O(n log n)).',
    },
    spaceComplexity: {
      type: Type.STRING,
      description: 'Big-O auxiliary space complexity of the submitted solution (e.g. O(1), O(n)).',
    },
    score: {
      type: Type.INTEGER,
      description: 'Overall technical interview score from 0 to 100.',
    },
    bugs: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'List of bugs, edge cases, or correctness issues found in the code.',
    },
    strengths: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'List of technical strengths, clean patterns, or good practices observed.',
    },
    summary: {
      type: Type.STRING,
      description: 'Concise executive technical summary in Spanish for the interviewer.',
    },
  },
  required: ['timeComplexity', 'spaceComplexity', 'score', 'bugs', 'strengths', 'summary'],
};

const SYSTEM_INSTRUCTION = [
  'You are a Principal Software Engineer conducting a rigorous technical interview review.',
  'Analyze the candidate code objectively for correctness, edge cases, time/space complexity, and code quality.',
  'Return strictly valid JSON matching the schema.',
  'Write `summary`, `bugs`, and `strengths` in clear professional Spanish; keep `timeComplexity` and `spaceComplexity` in standard Big-O notation.',
].join(' ');

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

export interface EvaluateCodeInput {
  code: string;
  language: string;
}

export async function evaluateCodeWithAI(input: EvaluateCodeInput): Promise<CodeEvaluationResult> {
  if (!env.GEMINI_API_KEY) {
    throw new AppError(
      503,
      'La evaluación con IA no está configurada en el servidor (falta GEMINI_API_KEY).',
      'AI_NOT_CONFIGURED',
    );
  }

  const trimmedCode = input.code.trim();
  if (trimmedCode.length === 0) {
    throw new AppError(400, 'No hay código para evaluar en la sala.', 'EMPTY_CODE');
  }

  const boundedCode =
    trimmedCode.length > MAX_CODE_LENGTH ? trimmedCode.slice(0, MAX_CODE_LENGTH) : trimmedCode;

  const ai = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
  const controller = new AbortController();
  const timeoutId = setTimeout(() => {
    controller.abort();
  }, AI_EVALUATION_TIMEOUT_MS);

  try {
    const response = await ai.models.generateContent({
      model: env.GEMINI_MODEL,
      contents: [
        `Lenguaje de programación: ${input.language}`,
        '',
        'Código enviado por el candidato:',
        '```',
        boundedCode,
        '```',
      ].join('\n'),
      config: {
        systemInstruction: SYSTEM_INSTRUCTION,
        responseMimeType: 'application/json',
        responseSchema: evaluationResponseSchema,
        temperature: 0.2,
        abortSignal: controller.signal,
      },
    });

    const rawText = response.text;
    if (!rawText) {
      throw new AppError(
        502,
        'El proveedor de IA devolvió una respuesta vacía.',
        'AI_INVALID_RESPONSE',
      );
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawText) as unknown;
    } catch {
      throw new AppError(
        502,
        'El proveedor de IA no devolvió un JSON válido.',
        'AI_INVALID_RESPONSE',
      );
    }

    const validated = codeEvaluationResultSchema.safeParse(parsedJson);
    if (!validated.success) {
      throw new AppError(
        502,
        'La respuesta de IA no cumple con el esquema de evaluación esperado.',
        'AI_INVALID_RESPONSE',
      );
    }

    return validated.data;
  } catch (error: unknown) {
    if (error instanceof AppError) {
      throw error;
    }

    if (isAbortError(error)) {
      throw new AppError(
        504,
        'La evaluación con IA excedió el tiempo límite de espera.',
        'AI_TIMEOUT',
      );
    }

    const safeMessage = error instanceof Error ? error.message : 'Unknown AI error';
    console.error('[AiEvaluator] evaluation failed:', safeMessage);

    throw new AppError(
      502,
      'No se pudo completar la evaluación con el servicio de IA.',
      'AI_PROVIDER_ERROR',
    );
  } finally {
    clearTimeout(timeoutId);
  }
}
