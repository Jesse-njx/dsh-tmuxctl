import { createUserMessage } from '@deepseek-ai/dsh-llm';
/** Build the notifier for one plugin context. */
export function makeNotifier(ctx, config) {
    const crosstalk = config.crosstalkPeer === '' ? undefined : ctx.get('crosstalk');
    return {
        emitCapture(agent, data) {
            if (agent === undefined)
                return;
            try {
                agent.session.append('tmux/capture', data);
            }
            catch {
                // Contained: the agent may be mid-disposal, or the event was rejected.
            }
        },
        injectNotice(agent, text, summary) {
            if (agent === undefined)
                return;
            try {
                agent.inject(createUserMessage({
                    content: [{ type: 'text', text }],
                    source: { kind: 'plugin', plugin: 'dsh-tmuxctl', form: 'notice', summary },
                }));
            }
            catch {
                // Contained: the agent may be disposed; the pane is tmux-owned either way.
            }
        },
        ...(crosstalk === undefined
            ? {}
            : {
                crosstalkSend: (text, summary) => crosstalk.send(config.crosstalkPeer, { text, summary }),
            }),
    };
}
//# sourceMappingURL=notify.js.map