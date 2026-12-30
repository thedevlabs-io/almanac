## A minute counts when both are true

1. This VS Code window has **focus**.
2. **You** did something in it in the last 15 minutes. `almanac.idleMinutes` changes how long.

Typing, scrolling, the terminal, a debugger and notebooks are all the same to it. A day in a terminal is a day of work.

| What happens | Does it count? |
| --- | --- |
| You read a long file | Yes, for 15 minutes after you last touched anything |
| You watch a build print its output | Yes, up to 30 minutes after you last touched anything |
| You switch to your browser | No, the clock stops at once |
| A dev server prints all night | No, output alone never starts the clock |
| You close the lid | No, sleep is not counted |

Run **Almanac: Why am I idle right now?** when the clock does something you did not expect.
