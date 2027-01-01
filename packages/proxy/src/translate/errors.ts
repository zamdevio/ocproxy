import type { ErrorKind } from './events';

export function errorKindForStatus(status: number): ErrorKind {
  switch (status) {
    case 400:
      return 'invalid_request_error';
    case 401:
      return 'authentication_error';
    case 403:
      return 'permission_error';
    case 404:
      return 'not_found_error';
    case 413:
      return 'request_too_large';
    case 429:
      return 'rate_limit_error';
    case 529:
      return 'overloaded_error';
    default:
      return status >= 500 ? 'api_error' : 'invalid_request_error';
  }
}

export function anthropicErrorBody(status: number, message: string): unknown {
  return { type: 'error', error: { type: errorKindForStatus(status), message } };
}

export function openaiErrorBody(status: number, message: string): unknown {
  return { error: { message, type: errorKindForStatus(status), code: errorKindForStatus(status) } };
}

export function geminiErrorBody(status: number, message: string): unknown {
  return { error: { code: status, message, status: errorKindForStatus(status).toUpperCase() } };
}

export function errorBodyFor(protocol: 'openai' | 'anthropic' | 'google', status: number, message: string): unknown {
  switch (protocol) {
    case 'anthropic':
      return anthropicErrorBody(status, message);
    case 'openai':
      return openaiErrorBody(status, message);
    case 'google':
      return geminiErrorBody(status, message);
    default: {
      const exhaustive: never = protocol;
      return exhaustive;
    }
  }
}
