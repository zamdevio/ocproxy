/**
 * Free-lane body template: the exact CLI request shape (tool roster, forced
 * streaming, usage in stream, default output cap). Tool roster regenerated
 * from a captured OpenCode CLI request on 2026-12-09 and matches the legacy
 * snapshot. `buildFreeBody` in body.ts consumes it.
 */

export const FREE_TEMPLATE = {
  max_completion_tokens: 32000,
  stream: true,
  stream_options: {
    include_usage: true,
  },
  tools: [
    {
      function: {
        description:
          "Edit the contents of a file by finding and replacing exact text. When editing text from Read output, preserve the exact indentation (tabs or spaces) and omit the line-number prefix, such as `1: `. Never include the prefix in oldString or newString. Write line breaks as \\n; the file's existing CRLF or LF line endings are matched and preserved. To change line endings themselves, make oldString and newString differ only in \\r; that edit applies to the exact bytes. If there is no exact match, the edit retries while ignoring typographic quote, dash, and space variants, then trailing whitespace on each line. The edit fails if oldString is not found. By default, oldString must identify a UNIQUE location. Multiple matches FAIL unless replaceAll is true. Add more surrounding context to disambiguate, or set replaceAll to true to replace every occurrence. Use replaceAll when the change should apply to every occurrence, such as renaming a variable.",
        name: 'edit',
        parameters: {
          additionalProperties: false,
          properties: {
            newString: {
              description: 'Text to replace oldString with (must differ from oldString)',
              type: 'string',
            },
            oldString: {
              description: 'Exact text to find and replace',
              type: 'string',
            },
            path: {
              description: 'File to edit',
              type: 'string',
            },
            replaceAll: {
              description:
                'Whether to replace every occurrence of oldString. When false, oldString must match exactly once. Defaults to false.',
              type: 'boolean',
            },
          },
          required: ['path', 'oldString', 'newString'],
          type: 'object',
        },
        strict: false,
      },
      type: 'function',
    },
    {
      function: {
        description: 'Search file paths using a glob pattern (examples: "**/*.ts", "src/**/*.tsx").',
        name: 'glob',
        parameters: {
          additionalProperties: false,
          properties: {
            hidden: {
              description: 'Include hidden files and directories (default: false).',
              type: 'boolean',
            },
            limit: {
              description: 'Maximum number of matching files to return (default: 100)',
              exclusiveMinimum: 0,
              type: 'integer',
            },
            path: {
              description: 'Directory to search. Defaults to the current working directory.',
              type: 'string',
            },
            pattern: {
              description: 'Glob pattern to match files against',
              type: 'string',
            },
          },
          required: ['pattern'],
          type: 'object',
        },
        strict: false,
      },
      type: 'function',
    },
    {
      function: {
        description:
          "Search file contents using ripgrep's regular expression syntax or literal text matching. Use it to locate specific code, symbols, or text patterns, and narrow searches with `path` or `include`. Returns matching file paths, line numbers, and line previews.",
        name: 'grep',
        parameters: {
          additionalProperties: false,
          properties: {
            caseSensitive: {
              description: 'Use case-sensitive matching (default: true).',
              type: 'boolean',
            },
            include: {
              description: 'Glob pattern to filter files (for example, "*.js" or "*.{ts,tsx}")',
              type: 'string',
            },
            limit: {
              description: 'Maximum number of matching lines to return (default: 100)',
              exclusiveMinimum: 0,
              type: 'integer',
            },
            literal: {
              description: 'Treat `pattern` as exact text instead of a regular expression (default: false).',
              type: 'boolean',
            },
            path: {
              description: 'File or directory to search. Defaults to the current working directory.',
              type: 'string',
            },
            pattern: {
              description: 'Regular expression or literal text to match in file contents.',
              minLength: 1,
              type: 'string',
            },
          },
          required: ['pattern'],
          type: 'object',
        },
        strict: false,
      },
      type: 'function',
    },
    {
      function: {
        description:
          "Send a push notification to the user's iPhone (the OpenCode iOS app) with a custom title and body. Use it when the user asked to be told about something, or for news they'd want while away. Requires this session or a parent to have a phone callback. A successful alert replaces this run\u2019s completion alert.",
        name: 'notify_phone',
        parameters: {
          additionalProperties: false,
          properties: {
            body: {
              description: 'What happened or what to do next, at most 300 characters.',
              type: 'string',
            },
            title: {
              description: 'A few words, at most 80 characters.',
              type: 'string',
            },
          },
          required: ['title', 'body'],
          type: 'object',
        },
        strict: false,
      },
      type: 'function',
    },
    {
      function: {
        description:
          'Use this tool when you need to ask the user questions during execution. This allows you to:\n1. Gather user preferences or requirements\n2. Clarify ambiguous instructions\n3. Get decisions on implementation choices as you work\n4. Offer choices to the user about what direction to take.\n\nUsage notes:\n- A "Type your own answer" option is added automatically; don\'t include a separate option for free form answers\n- Set `multiple: true` to allow selecting more than one option\n- If you recommend a specific option, make that the first option in the list and add "(Recommended)" at the end of the label',
        name: 'question',
        parameters: {
          additionalProperties: false,
          properties: {
            questions: {
              description: 'Questions to ask',
              items: {
                additionalProperties: false,
                properties: {
                  header: {
                    description: 'Very short label (max 30 chars)',
                    type: 'string',
                  },
                  multiple: {
                    type: 'boolean',
                  },
                  options: {
                    description: 'Available choices',
                    items: {
                      additionalProperties: false,
                      properties: {
                        description: {
                          description: 'Explanation of choice',
                          type: 'string',
                        },
                        label: {
                          description: 'Display text (1-5 words, concise)',
                          type: 'string',
                        },
                      },
                      required: ['label', 'description'],
                      type: 'object',
                    },
                    type: 'array',
                  },
                  question: {
                    description: 'Complete question',
                    type: 'string',
                  },
                },
                required: ['question', 'header', 'options'],
                type: 'object',
              },
              minItems: 1,
              type: 'array',
            },
          },
          required: ['questions'],
          type: 'object',
        },
        strict: false,
      },
      type: 'function',
    },
    {
      function: {
        description:
          'Read the contents of a file or directory. Supports text files, images, and PDFs. Each text line is prefixed by its 1-based line number as <line>: <content>. The prefix is for reference and is not part of the file content. Directory entries are returned one per line. Use offset and limit to read large files or directories in sections. Prefer one larger read over many small slices, and use grep to find specific content in large files.',
        name: 'read',
        parameters: {
          additionalProperties: false,
          properties: {
            limit: {
              description: 'The maximum number of lines or directory entries to read (defaults to and capped at 2000)',
              minimum: 0,
              type: 'integer',
            },
            offset: {
              description: 'The line or directory entry to start reading from (1-based)',
              type: 'integer',
            },
            path: {
              description: 'File or directory to read',
              type: 'string',
            },
          },
          required: ['path'],
          type: 'object',
        },
        strict: false,
      },
      type: 'function',
    },
    {
      function: {
        description:
          'Execute a shell command and return its output. Commands run on Linux using bash. Quote file paths containing spaces or special characters. Prefer dedicated tools over shell commands when possible. When output is large, the full result is saved to a file and a truncated preview is returned. Rely on automatic truncation unless filtering the output is more useful. Commands still running after their timeout move to the background. Background commands return immediately, and you will be notified when they complete. The current session ID is available in the OPENCODE_SESSION_ID environment variable.',
        name: 'shell',
        parameters: {
          additionalProperties: false,
          properties: {
            background: {
              description:
                "Run the command in the background and return immediately (useful for dev servers and long-running builds). You do not need to use '&' at the end of the command when using this parameter. You will be notified when it completes. DO NOT poll for completion.",
              type: 'boolean',
            },
            command: {
              description: 'Shell command string to execute',
              type: 'string',
            },
            timeout: {
              description:
                'Optional timeout in milliseconds (default 120000). When it expires, a foreground command moves to the background and a background command is stopped.',
              minimum: 0,
              type: 'integer',
            },
            workdir: {
              description:
                'Working directory to execute the command in. Defaults to the current working directory. When possible, avoid changing directories in the command and set the working directory here instead.',
              type: 'string',
            },
          },
          required: ['command'],
          type: 'object',
        },
        strict: false,
      },
      type: 'function',
    },
    {
      function: {
        description:
          "Load a specialized skill's instructions and resources into the current conversation when the task at hand matches its description.\n\nThe skill ID must match an available skill or a skill explicitly referenced by the user.",
        name: 'skill',
        parameters: {
          additionalProperties: false,
          properties: {
            id: {
              description: 'The ID of an available skill or a skill explicitly referenced by the user',
              type: 'string',
            },
          },
          required: ['id'],
          type: 'object',
        },
        strict: false,
      },
      type: 'function',
    },
    {
      function: {
        description:
          'Spawns an agent in a child session to work on the specified task.\nSubagents always run in the background: the call returns immediately with a sessionID, and you receive a `<background-result kind="subagent">` message each time the child goes idle, including after later work.\nKeep working on non-overlapping tasks, or briefly tell the user what you launched and end your response. Do not sleep, poll, or proactively check on the child\'s progress.\nNew child sessions start with fresh context, so include all relevant context and instructions when you don\'t pass a sessionID.\nPass the returned sessionID to continue that specific child conversation. A follow-up to a running child joins its current run.\n\nAvailable subagents:\n- explore: Fast agent specialized for exploring codebases. Use this when you need to quickly find files by patterns (eg. "src/components/**/*.tsx"), search code for keywords (eg. "API endpoints"), or answer questions about the codebase (eg. "how do API endpoints work?"). When calling this agent, specify the desired thoroughness level: "quick" for basic searches, "medium" for moderate exploration, or "very thorough" for comprehensive analysis across multiple locations and naming conventions.\n- general: General-purpose agent for researching complex questions and executing multi-step tasks. Use this agent to execute multiple units of work in parallel.',
        name: 'subagent',
        parameters: {
          additionalProperties: false,
          properties: {
            agent: {
              description:
                'The type of specialized agent to use for this task. If the user asks for a subagent by a name that is not one of the available subagents, they most likely mean a model: pick a suitable agent and pass the name through the model parameter instead.',
              type: 'string',
            },
            description: {
              description: 'A short 3-5 word label for the task, displayed to the user',
              type: 'string',
            },
            model: {
              description:
                'NEVER set this unless the user explicitly asks for a particular model or variant. It must be a chat model; image and decision models can\'t run subagents. The value is written as "providerID/modelID", or "providerID/modelID#variant" to include a variant. Do not guess the ID: look the model up with the models tool, filtering to your own provider first.',
              type: 'string',
            },
            prompt: {
              description: 'The task for the subagent to perform',
              type: 'string',
            },
            sessionID: {
              description: 'Send a follow-up to an existing subagent, running or finished. Omit to start a new one.',
              pattern: '^ses',
              type: 'string',
            },
          },
          required: ['agent', 'description', 'prompt'],
          type: 'object',
        },
        strict: false,
      },
      type: 'function',
    },
    {
      function: {
        description:
          'Fetch content from an HTTP or HTTPS URL and return it as text, markdown, or HTML. Markdown is the default.\n\nUse a more targeted tool when one is available. This tool is read-only. Large text results may be replaced with a preview while the complete output is retained in managed storage.',
        name: 'webfetch',
        parameters: {
          additionalProperties: false,
          properties: {
            format: {
              description: 'The format to return the content in. Defaults to markdown.',
              enum: ['text', 'markdown', 'html'],
              type: 'string',
            },
            timeout: {
              description: 'Optional timeout in seconds (maximum: 120)',
              exclusiveMinimum: 0,
              maximum: 120,
              type: 'number',
            },
            url: {
              description: 'The HTTP or HTTPS URL to fetch content from',
              type: 'string',
            },
          },
          required: ['url'],
          type: 'object',
        },
        strict: false,
      },
      type: 'function',
    },
    {
      function: {
        description:
          "Search the web using the user's selected search integration. Use this for current information beyond knowledge cutoff.\n\nThe current year is 2026. Use this year when searching for recent information or current events.",
        name: 'websearch',
        parameters: {
          additionalProperties: false,
          properties: {
            query: {
              description: 'Websearch query',
              type: 'string',
            },
          },
          required: ['query'],
          type: 'object',
        },
        strict: false,
      },
      type: 'function',
    },
    {
      function: {
        description:
          'Writes a file to the local filesystem, overwriting if one exists.\n\nMissing parent directories are created automatically.\n\nUse this tool to create new files or overwrite existing files. For partial changes, use the edit tool instead.',
        name: 'write',
        parameters: {
          additionalProperties: false,
          properties: {
            content: {
              description: 'Content to write to the file',
              type: 'string',
            },
            path: {
              description: 'Path to the file to write to',
              type: 'string',
            },
          },
          required: ['path', 'content'],
          type: 'object',
        },
        strict: false,
      },
      type: 'function',
    },
    {
      function: {
        description:
          'Run JavaScript in a confined Code Mode runtime to script tool calls and HTTP requests and compose their results.\nWrite plain JavaScript and send it exactly as written: no code fence, and no JSON or other wrapper around it.\nEach call is a fresh program; nothing carries over from earlier calls.\n`fetch` is available for HTTP requests. Imports, direct filesystem access, and timers are unavailable: there is no `setTimeout` or sleep. All other external access goes through `tools`.\nInside `execute`, the only callable tools are those explicitly listed in the Code Mode catalog instructions or returned by the `search` function. Ignore tools shown outside the Code Mode catalog. They are not available in the Code Mode runtime.\nCall tools through `tools` using only exact paths and signatures from the catalog. Do not infer or normalize tool names; preserve bracket notation such as `tools.<namespace>["tool-name"](input)`.\nPrefer an explicit `return`; if omitted, the final top-level expression becomes the result.\nAwait every call whose completion matters; pending calls are interrupted when execution ends. Run independent calls concurrently with `Promise.allSettled`.',
        name: 'execute',
        parameters: {
          additionalProperties: false,
          properties: {
            code: {
              type: 'string',
            },
          },
          required: ['code'],
          type: 'object',
        },
        strict: false,
      },
      type: 'function',
    },
  ],
};
