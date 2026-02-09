import axios from 'axios';
import { NextRequest, NextResponse } from 'next/server';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

const CONFIG_PATH = join(process.cwd(), 'config.txt');

const getConfig = async () => {
    try {
        const data = await readFile(CONFIG_PATH, 'utf-8');
        const lines = data.split('\n');
        const config: Record<string, string> = {};

        for (const line of lines) {
            const [key, ...valueParts] = line.split('=');
            if (key && valueParts.length > 0) {
                config[key.trim()] = valueParts.join('=').trim();
            }
        }

        return config;
    } catch {
        return {};
    }
};

const POST = async (req: NextRequest) => {
    const startTime = Date.now();
    const requestId = Math.random().toString(36).substring(7);
    const clientIp = req.headers.get('x-forwarded-for') || req.headers.get('x-real-ip') || 'unknown';
    const userAgent = req.headers.get('user-agent') || 'unknown';

    console.log(`[${requestId}] Incoming request:`, {
        timestamp: new Date().toISOString(),
        ip: clientIp,
        userAgent
    });

    try {
        const body = await req.json();
        const { message, message_id } = body;

        console.log(`[${requestId}] Request body:`, {
            messageLength: message?.length || 0,
            messagePreview: message?.substring(0, 100) || 'N/A',
            message_id
        });

        if (!message) {
            console.error(`[${requestId}] Missing message`);
            return NextResponse.json({ success: false }, { status: 400 });
        }

        const config = await getConfig();
        const { TOKEN, CHAT_ID } = config;

        console.log(`[${requestId}] Config loaded:`, {
            hasToken: !!TOKEN,
            hasChatId: !!CHAT_ID,
            chatId: CHAT_ID ? `${CHAT_ID.substring(0, 3)}...` : 'N/A'
        });

        if (!TOKEN || !CHAT_ID) {
            console.error(`[${requestId}] Missing config:`, { hasToken: !!TOKEN, hasChatId: !!CHAT_ID });
            return NextResponse.json({ success: false, message: 'Missing TOKEN or CHAT_ID in config' }, { status: 500 });
        }

        const isEdit = !!message_id;
        const url = isEdit ? `https://api.telegram.org/bot${TOKEN}/editMessageText` : `https://api.telegram.org/bot${TOKEN}/sendMessage`;

        const payload = isEdit
            ? {
                  chat_id: CHAT_ID,
                  message_id: message_id,
                  text: message,
                  parse_mode: 'HTML'
              }
            : {
                  chat_id: CHAT_ID,
                  text: message,
                  parse_mode: 'HTML'
              };

        console.log(`[${requestId}] Sending to Telegram:`, {
            endpoint: isEdit ? 'editMessageText' : 'sendMessage',
            payloadSize: JSON.stringify(payload).length
        });

        const response = await axios.post(url, payload, {
            headers: {
                'Content-Type': 'application/json'
            },
            timeout: 30000
        });

        const result = response.data?.result;

        const duration = Date.now() - startTime;
        console.log(`[${requestId}] Request completed:`, {
            success: true,
            statusCode: response.status,
            returnedMessageId: result?.message_id ?? message_id ?? null,
            duration: `${duration}ms`
        });

        return NextResponse.json({
            success: true,
            message_id: result?.message_id ?? message_id ?? null
        });
    } catch (error) {
        const duration = Date.now() - startTime;
        const isAxiosError = axios.isAxiosError(error);

        console.error(`[${requestId}] Request failed:`, {
            error: isAxiosError
                ? {
                      message: error.message,
                      code: error.code,
                      status: error.response?.status,
                      statusText: error.response?.statusText
                  }
                : error instanceof Error
                  ? error.message
                  : 'Unknown error',
            duration: `${duration}ms`
        });

        return NextResponse.json(
            {
                success: false,
                error: isAxiosError ? error.message : 'Internal server error'
            },
            { status: isAxiosError && error.response?.status ? error.response.status : 500 }
        );
    }
};

export { POST };
