# G27 Companion

App companheiro pro Logitech G27 — telemetria ao vivo (volante + pedais), zona morta, curva de resposta e perfis por jogo, com uma UI que não parece de 2010.

## O que ele NÃO faz

- **Não substitui o Logitech Profiler.** O Profiler continua rodando em segundo plano e é quem entrega o force feedback de verdade pro volante — esse app só lê o que o Windows já expõe (via Gamepad API) e mostra bonito.
- **Curva e zona morta aqui são pré-visualização/anotação**, salvas por perfil. Pra valer *dentro do jogo*, replique os mesmos números nos campos equivalentes do Profiler. Fazer a curva agir de verdade sobre o jogo exigiria criar um controle virtual (tipo vJoy/ViGEmBus) que intercepta e reescreve o sinal — dá pra evoluir pra isso depois, é bem mais trabalho.
- A tira de LED ao lado do volante **não é o RPM do jogo** (o app não tem telemetria de jogo nenhuma) — é reaproveitada pra mostrar o quão perto do batente de esterço você está.

## Build (via GitHub Actions, sem precisar de máquina Windows)

1. Cria um repositório novo e sobe essa pasta inteira.
2. O workflow em `.github/workflows/build.yml` já dispara sozinho em todo push na `main` (ou aciona manual em Actions → Build G27 Companion → Run workflow).
3. Quando terminar, baixa o artefato `g27-companion-windows` na aba **Actions** do run — é o instalador `.exe`.

## Build local (se algum dia tiver Windows com Node)

```
npm install
npm start        # roda em modo dev
npm run dist      # gera o instalador em dist/
```

## Primeiro uso

1. Abre o app com o G27 conectado e o Profiler já rodando.
2. Ele detecta o volante sozinho e entra direto na calibração (6 passos: neutro, esquerda, direita, embreagem, freio, acelerador — clica em "Capturar" em cada um).
3. Depois disso ele lembra a calibração entre sessões. Pra recalibrar, tem um botão no rodapé do painel.

## Ideias pra v2

- Controle virtual (vJoy/ViGEmBus) pra curva e zona morta valerem de verdade dentro do jogo, sem precisar copiar número pro Profiler.
- Troca automática de perfil por jogo (detectar o `.exe` rodando).
- Suavização de FFB via chamadas nativas ao DirectInput (a parte que exige código nativo de verdade).
