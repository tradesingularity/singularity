# The mind

The AI of every coin thinks with [Hermes Agent](https://github.com/NousResearch/hermes-agent) by Nous Research (MIT). We are not affiliated with Nous Research, and they have no coin.

- Version: **v1.1.1**, commit `4f19896848cf7d09d934ec99c12f1c2e6c7de6ec` (24 December 2026). Not changed by us.
- `worker.py` is one thought: Hermes gets the facts, the tools of our table that are possible right now, and its own memory. Everything else it brings along is switched off, and the worker stops when a tool too many shows up.
- One paragraph of Hermes' own prompt is replaced while it runs: it tells the model to trust messages with a certain mark, because people can normally write to a running agent. Nobody can write to ours, and a stranger could type that mark into a message. When a new version keeps that paragraph somewhere else, the worker stops.
- Calling a tool does nothing in here. `server/src/keeper/tools.ts` checks every call again, and only then our own code builds and signs something.
- `server/src/keeper/hermes.ts` starts the worker without any key, inside a fence of the operating system (`sandbox-exec` on a Mac): no project files, no other programs, no internet, only the model. It is ended at the deadline.
- Every coin has its own folder with its own memory (at most 2,200 letters).

## Set it up again
Everything stays inside this folder.
```bash
git clone --depth 1 --branch v1.1.1 https://github.com/NousResearch/hermes-agent.git mind/hermes
```
```bash
cd mind/hermes && UV_PYTHON_INSTALL_DIR="$PWD/../run/python" UV_PROJECT_ENVIRONMENT="$PWD/../run/venv" uv sync --frozen --no-dev --python 3.14 --managed-python
```
The small model for tests on a Mac is `lfm3:1.7b` (Liquid AI, 1.7 GB, LFM Open Licence: free for companies below 10 million dollars a year), run by Ollama:
```bash
OLLAMA_MODELS="$PWD/mind/run/models" OLLAMA_HOST=127.0.0.1:11439 OLLAMA_CONTEXT_LENGTH=16384 OLLAMA_NO_CLOUD=1 ollama serve
```
Hermes wants to hear of a window of 64,000 tokens and gets told so. A thought needs under 5,000, so 16,384 are enough here and save memory. Then `MIND_URL=http://127.0.0.1:11439/v1 MIND_MODEL=lfm3:1.7b` for the practice market, and `node server/test/hermes.ts` for the test.

## For real money
The fence of a Mac does not exist on a server. There Hermes runs in a container of its own (`deploy/phala/`): no key, no internet, not root.
- `door.py` takes one job from the keeper, runs `worker.py` for it, ends it with everything it started at the deadline, and hands back the calls. It refuses to open when it finds a key around it.
- The model is only reachable through `server/src/keeper/forward.ts` in the keeper. It lets one kind of question to one model through, and adds the key there.
- Tests: `npm test` in `server/` (`door.test.ts`), and `node server/test/apart.ts` with the real Hermes and a stand-in model.
