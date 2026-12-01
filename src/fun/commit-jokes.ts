/*
 * Commit jokes for the stage (speech bubbles and chat).
 *
 * Source: https://github.com/ngerakines/commitment (commit_messages.txt),
 * licensed under the MIT License. Curated for a family-friendly stream:
 * profanity, adult topics, real people and companies, placeholders and
 * harmful shell commands were removed; obvious typos (that are not the
 * joke) were fixed.
 *
 * MIT License
 *
 * Copyright (c) 2010-2024 Nick Gerakines
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */

/** Short jokes (at most 22 characters) for speech bubbles. */
export const COMMIT_JOKES_SHORT: readonly string[] = [
  "Fingers crossed!",
  "It works!",
  "It's Working!",
  "Oh no",
  "My bad",
  "Derp",
  "Fix the fixes",
  "fix tpyo",
  "speling is difikult",
  "third time's a charm",
  "Revert this commit",
  "Commit committed",
  "TODO: Fix later",
  "WIP, always",
  "Friday 5pm",
  "hoo boy",
  "rats",
  "doh.",
  "I'm human",
  "Please forgive me",
  "Best commit ever",
  "Testing the test",
  "Popping stash",
  "Does this work",
  "that's all folks",
  "that coulda been bad",
  "the magic is real",
  "Here be Dragons",
  "Don't push this commit",
  "DEAL WITH IT",
  "Whee, good night.",
  "Pipeline goes brrrrrrr",
  "Ugh. Bad rebase.",
  "hey, look over there!",
  "yolo push",
  "I was wrong...",
  "Not sure why",
  "It compiles! Ship it!",
  "This is not a commit",
  "This commit is a lie",
  "Testing in progress ;)",
  "betterer code",
  "I think now it works",
  "should work now.",
  "Made it to compile...",
  "Fixed the build.",
  "hacky sack",
  "It's time to go home",
  "TDD: 1, Me: 0",
  "It worked for me...",
  "Easteregg",
  "c&p fail",
  "COMMIT ALL THE FILES!",
  "Who Let the Bugs Out??",
  "enabled ultra instinct",
  "git please work",
  "haha yes it works now",
  "needs more cow bell",
  "omg what have I done?",
  "should work I guess...",
  "tl;dr",
  "totally more readable",
  "Blaming regex.",
  "I CAN HAZ COMMENTZ.",
  "Errare humanum est.",
  "For great justice.",
  "For real, this time.",
  "It's secret!",
  "Things went wrong...",
  "I made leetle mistake",
  "Fixed unnecessary bug.",
  "Fixed what was broken.",
  "Squash me",
  "Fixed mispeling",
  "Does not work.",
  "Fixed a little bug...",
];

/** Longer jokes (at most 100 characters) for chat; includes all short ones. */
export const COMMIT_JOKES: readonly string[] = [
  ...COMMIT_JOKES_SHORT,
  "It works on my computer",
  "Become a programmer, they said. It'll be fun, they said.",
  "Don't Ask Me, I Have No Idea Why This Works Either",
  "I have no idea what I'm doing here.",
  "Give me a break, it's 2am. But it works now.",
  "Ok, 5am, it works. For real.",
  "I had a cup of tea and now it's fixed",
  "I transformed a bug into a feature. Once you learn how, you'll never forget it",
  "Batman! (this commit has no parents)",
  "All your codebase are belong to us.",
  "One does not simply merge into master",
  "This Is Why We Don't Push To Production On Fridays",
  "This is why the cat shouldn't sit on my keyboard.",
  "Your commit is writing checks your merge can't cash.",
  "pay no attention to the man behind the curtain",
  "put code that worked where the code that didn't used to be",
  "small is a real HTML tag, who knew.",
  "who has two thumbs and is a genius? not this guy!",
  "Reticulating splines...",
  "Spinning up the hamster...",
  "The dog is eating my code",
  "Refactor factories, revisit visitors",
  "Glue. Match sticks. Paper. Build script!",
  "Not one conflict, today was a good day.",
  "Low On Caffeine, Please Forgive Coding Style",
  "Merging 'WIP: Do Not Merge This Branch' Into Master",
  "I will not apologize for art.",
  "A long time ago, in a galaxy far far away...",
  "copy and paste is not a design pattern",
  "does it work? maybe. will I check? no.",
  "This should work until december 2013.",
  "This really should not take 19 minutes to build.",
  "Does anyone read this? I'll be at the coffee shop across the street.",
  "Done, to whoever merges this, good luck.",
  "Next time someone asks you how to fix an infinite loop, remember this commit",
  "It'd be nice if type errors caused the compiler to issue a type error",
  "a few bits tried to escape, but we caught them",
  "One little whitespace gets its very own commit! Oh, life is so erratic!",
];
