import axios from 'axios';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

const API_BASE_URL = 'http://localhost:3000'; // Backend port

export const apiClient = axios.create({
    baseURL: API_BASE_URL,
    headers: {
        'Content-Type': 'application/json',
    },
    withCredentials: true,
});

const STORAGE_KEY = 'expensify_auth';

apiClient.interceptors.request.use(
    async (config) => {
        const stored = await AsyncStorage.getItem(STORAGE_KEY);
        if (stored) {
            const { token } = JSON.parse(stored);
            if (token) {
                config.headers.Authorization = `Bearer ${token}`;
            }
        }
        return config;
    },
    (error) => Promise.reject(error)
);

export function clearAuthToken(): Promise<void> {
    return AsyncStorage.removeItem(STORAGE_KEY);
}

export function formatApiError(error: unknown): string {
    if (axios.isAxiosError(error)) {
        return error.response?.data?.message ?? error.message;
    }
    return 'Unknown API error';
}

// --- problem+json support (RFC 7807) ---

export interface ProblemJson {
    type?: string;
    title?: string;
    status?: number;
    detail?: string;
    [key: string]: unknown;
}

export class ApiProblemError extends Error {
    status?: number;
    problemType?: string;
    problem?: ProblemJson;

    constructor(problem: ProblemJson | undefined, status?: number, fallbackMessage?: string) {
        super(problem?.title || problem?.detail || fallbackMessage || 'Request failed');
        this.name = 'ApiProblemError';
        this.status = status;
        this.problemType = problem?.type;
        this.problem = problem;
    }
}

export function parseProblemJson(error: unknown): ApiProblemError {
    if (axios.isAxiosError(error)) {
        const status = error.response?.status;
        const data = error.response?.data;
        const isProblem =
            data &&
            typeof data === 'object' &&
            (data.type || data.title || data.status || data.detail);
        if (isProblem) {
            return new ApiProblemError(data as ProblemJson, status, error.message);
        }
        return new ApiProblemError(undefined, status, error.message);
    }
    return new ApiProblemError(undefined, undefined, 'Unknown API error');
}

// --- low-level helpers ---

export async function post<T = any>(url: string, body?: unknown, config?: Record<string, unknown>): Promise<T> {
    try {
        const response = await apiClient.post(url, body, { withCredentials: true, ...config });
        return response.data as T;
    } catch (error) {
        throw parseProblemJson(error);
    }
}

export interface LoginResult {
    accessToken: string;
    [key: string]: unknown;
}

export async function login(email: string, password: string): Promise<LoginResult> {
    try {
        const data = await post<LoginResult>('/api/v1/auth/login', { email, password });
        return data;
    } catch (error) {
        // Surface a 401 problem+json (invalid-credentials) distinctly, without
        // leaking account-existence information beyond what the server provides.
        if (error instanceof ApiProblemError && error.status === 401) {
            throw error;
        }
        throw error;
    }
}
