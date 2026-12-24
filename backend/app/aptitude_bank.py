"""Aptitude questions: a fixed bank, plus generators that never run out.

A generator works out its answer in code, so a new question every day is as
reliable as one from the bank. Question ids come from the wording, which lets a
candidate's next exam or practice skip what they have already seen.
"""
import hashlib
import itertools
import random

CATEGORIES = ("Quantitative Aptitude", "Logical Reasoning", "Verbal Ability", "Data Interpretation", "Analytical Reasoning")
LEVELS = ("Easy", "Medium", "Hard")
PER_CELL = 2  # 5 categories x 3 levels x 2 = 30 questions


def question(question_id, category, difficulty, prompt, options, answer, explanation):
    return {
        "id": question_id,
        "category": category,
        "difficulty": difficulty,
        "prompt": prompt,
        "options": [{"key": chr(65 + index), "text": text} for index, text in enumerate(options)],
        "answer": answer,
        "explanation": explanation,
    }


def shuffled(rng, question_id, category, difficulty, prompt, correct, wrong, explanation):
    """A question from its right answer and at least three wrong ones."""
    choices = []
    for option in wrong:
        if option != correct and option not in choices:
            choices.append(option)
    if len(choices) < 3:
        raise ValueError(f"Not enough wrong options for: {prompt}")
    options = [correct, *choices[:3]]
    rng.shuffle(options)
    return question(question_id, category, difficulty, prompt, options, chr(65 + options.index(correct)), explanation)


def number_id(prompt):
    return "g-" + hashlib.sha256(prompt.encode()).hexdigest()[:12]


def numeric(rng, category, difficulty, prompt, correct, near, explanation, show=str):
    """`near` holds the results of typical mistakes; more are added if some coincide."""
    wrong = [value for value in near if value > 0 and value != correct]
    step = max(1, round(correct * 0.1))
    wrong += [value for k in (1, 2, 3, 4) for value in (correct + k * step, correct - k * step) if value > 0]
    return shuffled(rng, number_id(prompt), category, difficulty, prompt, show(correct), [show(value) for value in wrong], explanation)


def rupees(value):
    return f"Rs. {value:,}"


def percent(value):
    return f"{value}%"


QUANT, LOGIC, VERBAL, DATA, ANALYTIC = CATEGORIES


# --- numbers -----------------------------------------------------------------

def discount(rng):
    price, off = rng.randrange(4, 41) * 100, rng.choice((5, 10, 15, 20, 25, 30, 40))
    cut = price * off // 100
    return numeric(rng, QUANT, "Easy", f"A product marked at Rs. {price:,} is sold at a {off}% discount. What is its selling price?",
                   price - cut, [price - off, price + cut, cut],
                   f"{off}% of Rs. {price:,} is Rs. {cut:,}, so the price is Rs. {price:,} - Rs. {cut:,} = Rs. {price - cut:,}.", rupees)


def distance(rng):
    speed, halves = rng.randrange(8, 19) * 5, rng.choice((3, 5, 7, 9))
    hours = halves / 2
    if speed * halves % 2:
        speed += 5
    total = speed * halves // 2
    return numeric(rng, QUANT, "Easy", f"A car drives at {speed} km/h for {hours} hours. How far does it go?",
                   total, [speed * (halves // 2), speed * (halves // 2 + 1), total + 10],
                   f"Distance is speed times time: {speed} x {hours} = {total} km.", lambda v: f"{v} km")


def simple_interest(rng):
    principal, rate, years = rng.randrange(10, 91) * 100, rng.choice((4, 5, 6, 8, 10, 12)), rng.choice((2, 3, 4, 5))
    interest = principal * rate * years // 100
    return numeric(rng, QUANT, "Medium",
                   f"Rs. {principal:,} is lent at {rate}% simple interest per year. What is the total amount after {years} years?",
                   principal + interest, [interest, principal + principal * rate // 100, principal + interest + principal * rate // 100],
                   f"Interest is {principal:,} x {rate} x {years} / 100 = Rs. {interest:,}. Added to the principal, that is Rs. {principal + interest:,}.", rupees)


def work_together(rng):
    a, b = rng.choice(((3, 6), (6, 12), (10, 15), (12, 24), (20, 30), (15, 30), (9, 18), (8, 24), (21, 28), (18, 36), (4, 12), (30, 60), (14, 35), (12, 36)))
    both = a * b // (a + b)
    return numeric(rng, QUANT, "Medium", f"Asha finishes a job in {a} days and Vikram in {b} days. How many days do they need together?",
                   both, [(a + b) // 2, b - a, both + 1, both + 2],
                   f"Each day they finish 1/{a} + 1/{b} = 1/{both} of the job, so they need {both} days.", lambda v: f"{v} days")


def train_platform(rng):
    speed, pole = rng.randrange(10, 31), rng.randrange(6, 16)
    train, extra = speed * pole, rng.randrange(4, 16)
    platform = speed * extra
    return numeric(rng, QUANT, "Hard",
                   f"A {train} m train passes a pole in {pole} seconds. How long does it take to pass a {platform} m platform at the same speed?",
                   pole + extra, [extra, pole + extra + 2, pole + extra - 1, 2 * pole],
                   f"Speed is {train}/{pole} = {speed} m/s. It must cover {train} + {platform} = {train + platform} m, which takes {pole + extra} s.",
                   lambda v: f"{v} s")


def mixture(rng):
    volume, share = rng.choice((20, 40, 60, 80, 100)), rng.choice((10, 15, 20, 25, 30, 35, 40))
    acid = volume * share // 100
    add = volume - 2 * acid
    return numeric(rng, QUANT, "Hard", f"A {volume} L solution is {share}% acid. How much pure acid must be added to make it 50% acid?",
                   add, [volume * (50 - share) // 100, acid, add + 2],
                   f"It holds {acid} L of acid. Solving ({acid} + x) / ({volume} + x) = 0.5 gives x = {add} L.", lambda v: f"{v} L")


# --- logic -------------------------------------------------------------------

def series_add(rng):
    start, step = rng.randrange(2, 30), rng.randrange(3, 13)
    terms = [start + step * n for n in range(5)]
    return numeric(rng, LOGIC, "Easy", f"Find the next number: {', '.join(map(str, terms[:4]))}, __.",
                   terms[4], [terms[4] + 1, terms[4] - 1, terms[4] + step],
                   f"Each number is {step} more than the one before, so the next is {terms[4]}.")


def letter_code(rng):
    words = ("CAT", "DOG", "BAG", "FAN", "LAMP", "KING", "BOLD", "HAND", "MILK", "ROAD", "SHIP", "TREE", "GOLD", "FISH")
    example, word = rng.sample(words, 2)
    shift = rng.choice((1, 2, 3))
    code = lambda text, by: "".join(chr((ord(c) - 65 + by) % 26 + 65) for c in text)  # noqa: E731
    prompt = f"In a code, {example} is written as {code(example, shift)}. How is {word} written?"
    right = code(word, shift)
    return shuffled(rng, number_id(prompt), LOGIC, "Easy", prompt, right,
                    [code(word, shift + 1), code(word, -shift), right[:-1] + code(right[-1], 1), code(word, shift + 2)],
                    f"Every letter moves {shift} place{'s' if shift > 1 else ''} forward in the alphabet, so {word} becomes {right}.")


def growing_gaps(rng):
    start, gap, grow = rng.randrange(1, 12), rng.randrange(2, 7), rng.randrange(2, 5)
    terms = [start]
    for n in range(5):
        terms.append(terms[-1] + gap + grow * n)
    return numeric(rng, LOGIC, "Medium", f"Find the next term: {', '.join(map(str, terms[:5]))}, __.",
                   terms[5], [terms[5] - grow, terms[5] + grow, terms[5] + 1],
                   f"The gaps are {', '.join(str(terms[n + 1] - terms[n]) for n in range(4))}: each is {grow} more than the last. The next gap is {terms[5] - terms[4]}, giving {terms[5]}.")


def weekday(rng):
    days = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")
    today, ahead = rng.randrange(7), rng.randrange(17, 100)
    prompt = f"Today is {days[today]}. What day is it in {ahead} days?"
    right = days[(today + ahead) % 7]
    return shuffled(rng, number_id(prompt), LOGIC, "Medium", prompt, right, [days[(today + ahead + k) % 7] for k in (1, 6, 2, 5)],
                    f"{ahead} days are {ahead // 7} full weeks and {ahead % 7} extra day{'' if ahead % 7 == 1 else 's'}, so it is {right}.")


def multiply_add(rng):
    start, times, plus = rng.randrange(2, 8), rng.choice((2, 3)), rng.randrange(1, 6)
    terms = [start]
    for _ in range(4):
        terms.append(terms[-1] * times + plus)
    return numeric(rng, LOGIC, "Hard", f"Find the next number: {', '.join(map(str, terms[:4]))}, __.",
                   terms[4], [terms[3] * times, terms[3] * times - plus, terms[4] + times],
                   f"Each number is multiplied by {times}, then {plus} is added: {terms[3]} x {times} + {plus} = {terms[4]}.")


def two_series(rng):
    a, b, up, times = rng.randrange(3, 15), rng.randrange(2, 6), rng.randrange(2, 9), rng.choice((2, 3))
    first, second = [a + up * n for n in range(4)], [b * times ** n for n in range(3)]
    terms = [first[0], second[0], first[1], second[1], first[2], second[2]]
    return numeric(rng, LOGIC, "Hard", f"Find the next number: {', '.join(map(str, terms))}, __.",
                   first[3], [second[2] * times, first[3] + 1, terms[-1] + up],
                   f"Two series take turns. {first[0]}, {first[1]}, {first[2]} goes up by {up}, so the next number is {first[3]}.")


# --- data --------------------------------------------------------------------

def average_three(rng):
    mean, a, b = rng.randrange(20, 90), rng.randrange(2, 15), rng.randrange(2, 15)
    values = [mean - a, mean + a + b, mean - b]
    rng.shuffle(values)
    return numeric(rng, DATA, "Easy", f"A shop served {values[0]}, {values[1]} and {values[2]} customers on three days. What was the average per day?",
                   mean, [sorted(values)[1], mean + 2, mean - 1],
                   f"The total is {sum(values)}, and {sum(values)} / 3 = {mean}.")


def increase(rng):
    base, rate = rng.choice((40, 60, 80, 120, 160, 200, 240, 300, 400)), rng.choice((5, 10, 15, 20, 25, 30, 35, 45, 50, 60))
    new = base * (100 + rate) // 100
    level = "Easy" if rate % 10 == 0 else "Medium"
    base, new = (base, new) if base * rate % 100 == 0 else (base * 5, base * (100 + rate) // 20)
    return numeric(rng, DATA, level, f"Monthly orders rose from {base} to {new}. What was the percentage increase?",
                   rate, [round((new - base) / new * 100), rate + 5, rate + 10],
                   f"The increase is {new - base} on a base of {base}: {new - base}/{base} x 100 = {rate}%.", percent)


def easy_increase(rng):
    while True:
        item = increase(rng)
        if item["difficulty"] == "Easy":
            return item


def share_left(rng):
    total = rng.choice((40, 60, 80, 120, 200))
    last = rng.choice((10, 15, 20, 25, 30, 35, 40))
    if total * last % 100:
        total = 200
    rest = total - total * last // 100
    first = rng.randrange(rest // 3, rest // 2)
    return numeric(rng, DATA, "Medium", f"A company has {total} employees: {first} in engineering, {rest - first} in sales and the rest in support. What percentage are in support?",
                   last, [last + 5, last - 5, last + 10, 100 - last],
                   f"Support has {total} - {first} - {rest - first} = {total - rest} people, and {total - rest}/{total} = {last}%.", percent)


def funnel(rng):
    people, first, second = rng.choice((400, 500, 600, 800, 1000, 1200)), rng.choice((20, 25, 30, 35, 40, 45)), rng.choice((20, 40, 60, 80))
    passed = people * first // 100
    final = passed * second // 100
    return numeric(rng, DATA, "Hard", f"{people:,} people apply. {first}% pass screening, and {second}% of those pass the interview. How many pass the interview?",
                   final, [people * second // 100, people * abs(second - first) // 100, passed],
                   f"Screening leaves {passed}. {second}% of {passed} is {final}.")


def above_average(rng):
    mean, spread, rate = rng.choice((40, 60, 80, 120)), rng.randrange(4, 18), rng.choice((25, 50, 75))
    last = mean * (100 + rate) // 100
    return numeric(rng, DATA, "Hard",
                   f"Revenue in Rs. lakh was Q1 {mean - spread}, Q2 {mean}, Q3 {mean + spread} and Q4 {last}. By what percentage is Q4 above the average of the first three quarters?",
                   rate, [round((last - mean) / last * 100), rate - 5, rate + 10],
                   f"The average of Q1 to Q3 is {mean}. Q4 is {last - mean} more, and {last - mean}/{mean} = {rate}%.", percent)


# --- analysis ----------------------------------------------------------------

NAMES = ("Asha", "Bilal", "Chitra", "Dev", "Esha", "Farhan", "Gita", "Harish", "Isha", "Jatin", "Kavya", "Leo")


def age_order(rng, people, difficulty):
    order = rng.sample(NAMES, people)  # oldest first
    clues = [f"{older} is older than {younger}" for older, younger in zip(order, order[1:])]
    rng.shuffle(clues)
    ask, place = rng.choice((("oldest", 0), ("youngest", people - 1), ("second oldest", 1), ("second youngest", people - 2)))
    prompt = f"{'. '.join(clues)}. Who is the {ask}?"
    right = order[place]
    return shuffled(rng, number_id(prompt), ANALYTIC, difficulty, prompt, right,
                    [name for name in order if name != right] + ["Cannot be determined"],
                    f"From oldest to youngest the order is {', '.join(order)}, so the answer is {right}.")


def ages_easy(rng):
    return age_order(rng, 4, "Easy")


def ages_medium(rng):
    return age_order(rng, 5, "Medium")


def seat_row(rng):
    """Clues are added until only one seating fits, found by trying them all."""
    people = sorted(rng.sample(NAMES, 5))
    row = rng.sample(people, 5)
    at = {name: index for index, name in enumerate(row)}
    clues = []
    for a, b in itertools.permutations(people, 2):
        if at[b] - at[a] == 1:
            clues.append((f"{a} sits immediately to the left of {b}", lambda s, a=a, b=b: s[b] - s[a] == 1))
        elif at[a] < at[b]:
            clues.append((f"{a} sits somewhere to the left of {b}", lambda s, a=a, b=b: s[a] < s[b]))
        if abs(at[a] - at[b]) == 2 and a < b:
            clues.append((f"Exactly one person sits between {a} and {b}", lambda s, a=a, b=b: abs(s[a] - s[b]) == 2))
    for name in people:
        if at[name] in (0, 4):
            clues.append((f"{name} sits at one end", lambda s, name=name: s[name] in (0, 4)))
    rng.shuffle(clues)
    seatings = [dict(zip(order, range(5))) for order in itertools.permutations(people)]
    used = []
    for text, holds in clues:
        fits = [seating for seating in seatings if holds(seating)]
        if len(fits) < len(seatings):
            seatings = fits
            used.append(text)
        if len(seatings) == 1:
            break
    place, label = rng.choice(((1, "second from the left"), (2, "in the middle"), (3, "second from the right")))
    prompt = f"{', '.join(people[:-1])} and {people[-1]} sit in a row. Left and right are as you see them. {'. '.join(used)}. Who sits {label}?"
    return shuffled(rng, number_id(prompt), ANALYTIC, "Hard", prompt, row[place], [name for name in people if name != row[place]],
                    f"Only one order fits every clue, from left to right: {', '.join(row)}.")


def task_order(rng):
    tasks = rng.sample(("design", "budget", "testing", "training", "launch", "review", "purchase", "survey"), 4)
    clues = [f"The {a} must be finished before the {b} starts" for a, b in zip(tasks, tasks[1:])]
    rng.shuffle(clues)
    ask, place = rng.choice((("third", 2), ("second", 1), ("last", 3)))
    prompt = f"A project has four steps, done one at a time. {'. '.join(clues)}. Which step comes {ask}?"
    right = tasks[place]
    return shuffled(rng, number_id(prompt), ANALYTIC, "Medium", prompt, right.capitalize(), [task.capitalize() for task in tasks if task != right],
                    f"The only order that works is {', then '.join(tasks)}.")


GENERATORS = {
    (QUANT, "Easy"): (discount, distance), (QUANT, "Medium"): (simple_interest, work_together), (QUANT, "Hard"): (train_platform, mixture),
    (LOGIC, "Easy"): (series_add, letter_code), (LOGIC, "Medium"): (growing_gaps, weekday), (LOGIC, "Hard"): (multiply_add, two_series),
    (DATA, "Easy"): (average_three, easy_increase), (DATA, "Medium"): (share_left,), (DATA, "Hard"): (funnel, above_average),
    (ANALYTIC, "Easy"): (ages_easy,), (ANALYTIC, "Medium"): (ages_medium, task_order), (ANALYTIC, "Hard"): (seat_row,),
}

# Language cannot be generated safely, so these are written by hand: the right
# answer first, then three wrong ones. The order is mixed when a question is used.
VERBAL_BANK = [
    ("Easy", "Choose the word closest in meaning to 'reliable'.", "Dependable", "Flexible", "Expensive", "Careless", "Something reliable can be depended on."),
    ("Easy", "Choose the word opposite in meaning to 'expand'.", "Shrink", "Grow", "Extend", "Repeat", "To expand is to get larger; to shrink is to get smaller."),
    ("Easy", "Choose the correct word: 'The team has finished ___ report.'", "its", "it's", "its'", "it is", "'Its' shows possession. 'It's' is short for 'it is'."),
    ("Easy", "Choose the correct sentence.", "She doesn't agree with the plan.", "She don't agree with the plan.", "She doesn't agrees with the plan.", "She not agree with the plan.", "'She' takes 'does not', followed by the base verb 'agree'."),
    ("Easy", "Choose the word closest in meaning to 'assist'.", "Help", "Delay", "Refuse", "Observe", "To assist someone is to help them."),
    ("Easy", "Fill the blank: 'We have worked here ___ 2021.'", "since", "for", "from", "by", "'Since' goes with a starting point. 'For' goes with a length of time."),
    ("Easy", "Which word is spelled correctly?", "Accommodate", "Acommodate", "Accomodate", "Acomodate", "Accommodate has two c's and two m's."),
    ("Easy", "Choose the word opposite in meaning to 'scarce'.", "Plentiful", "Rare", "Costly", "Hidden", "Scarce means in short supply; plentiful means there is more than enough."),
    ("Medium", "Choose the word closest in meaning to 'mitigate'.", "Lessen", "Measure", "Ignore", "Provoke", "To mitigate a risk is to make it less severe."),
    ("Medium", "Choose the correct sentence.", "The number of errors has fallen.", "The number of errors have fallen.", "The numbers of error has fallen.", "The number of error have fallen.", "'The number' is singular, so it takes 'has'."),
    ("Medium", "Fill the blank: 'If the server ___ again, call the on-call engineer.'", "fails", "will fail", "would fail", "failed", "A likely future condition uses the present tense after 'if'."),
    ("Medium", "Choose the best connector: 'The release was delayed; ___, the team used the time to fix bugs.'", "meanwhile", "unless", "whereas", "lest", "'Meanwhile' links two things happening over the same time."),
    ("Medium", "Choose the word opposite in meaning to 'ambiguous'.", "Clear", "Vague", "Doubtful", "Complex", "Ambiguous means open to more than one meaning."),
    ("Medium", "Which sentence is in the passive voice?", "The report was approved by the manager.", "The manager approved the report.", "The manager is approving the report.", "The manager will approve the report.", "In the passive, the subject receives the action."),
    ("Medium", "Fill the blank: 'She is responsible ___ onboarding new staff.'", "for", "of", "to", "with", "The fixed phrase is 'responsible for'."),
    ("Medium", "Complete the pair: Author is to book as composer is to ___.", "Symphony", "Orchestra", "Piano", "Concert hall", "An author creates a book; a composer creates a symphony."),
    ("Hard", "Choose the word closest in meaning to 'pragmatic'.", "Practical", "Stubborn", "Idealistic", "Talkative", "A pragmatic person deals with things as they are."),
    ("Hard", "Choose the correct sentence.", "Hardly had we started when the power failed.", "Hardly we had started when the power failed.", "Hardly had we started than the power failed.", "Hardly did we started when the power failed.", "After 'hardly' at the start, the verb comes before the subject, and it pairs with 'when'."),
    ("Hard", "Which sentence has a dangling modifier?", "Walking to work, the rain soaked my coat.", "Walking to work, I got soaked by the rain.", "While I walked to work, the rain soaked my coat.", "The rain soaked my coat as I walked to work.", "It reads as if the rain was walking to work."),
    ("Hard", "Choose the word opposite in meaning to 'exacerbate'.", "Relieve", "Worsen", "Exaggerate", "Examine", "To exacerbate a problem is to make it worse."),
    ("Hard", "Fill the blank: 'The manager insisted that he ___ the meeting.'", "attend", "attends", "attended to", "attending", "After 'insist that', formal English uses the base form of the verb."),
    ("Hard", "All reports are checked. Some checked items are late. Which conclusion must be true?", "Every report is checked.", "Some reports are late.", "No report is late.", "Every late item is a report.", "Only the first statement speaks about reports; the late items may be something else."),
    ("Hard", "Choose the word that best completes: 'Her ___ reply left no room for doubt.'", "unequivocal", "equivocal", "tentative", "verbose", "Unequivocal means completely clear."),
    ("Hard", "Choose the correct sentence.", "Between you and me, the plan needs work.", "Between you and I, the plan needs work.", "Between you and myself, the plan need work.", "Between yourself and I, the plan needs work.", "'Between' is a preposition, so it takes 'me'."),
]


def verbal_items():
    for difficulty, prompt, correct, *wrong, explanation in VERBAL_BANK:
        yield "v-" + hashlib.sha256((prompt + correct).encode()).hexdigest()[:12], difficulty, prompt, correct, wrong, explanation


def pick_cell(rng, bank, category, difficulty, count, seen):
    """`count` questions of one kind, new to this candidate wherever possible."""
    fixed = [item for item in bank if item["category"] == category and item["difficulty"] == difficulty]
    if category == VERBAL:
        fixed += [shuffled(rng, key, VERBAL, level, prompt, correct, wrong, explanation)
                  for key, level, prompt, correct, wrong, explanation in verbal_items() if level == difficulty]
    rng.shuffle(fixed)
    fresh = [item for item in fixed if item["id"] not in seen]
    makers = list(GENERATORS.get((category, difficulty), ()))
    if makers:
        # Different kinds first: one question from each generator, bank questions between them.
        rng.shuffle(makers)
        made = []
        for maker in makers * 20:
            item = maker(rng)
            if item["id"] not in seen and item["id"] not in {other["id"] for other in made}:
                made.append(item)
            if len(made) >= count:
                break
        mixed = made + fresh
        chosen = made[:1] + rng.sample(mixed[1:], min(count - 1, len(mixed) - 1)) if made else fresh[:count]
    else:
        chosen = fresh[:count]
    if len(chosen) < count:  # everything has been seen: the one from longest ago comes back
        have = {item["id"] for item in chosen}
        old = sorted((item for item in fixed if item["id"] not in have), key=lambda item: seen.get(item["id"], 0))
        chosen += old[:count - len(chosen)]
    return chosen


def build_round(bank, seen=None, rng=None):
    """Thirty questions, balanced over category and difficulty, in mixed order."""
    rng = rng or random.SystemRandom()
    chosen = [item for category in CATEGORIES for level in LEVELS for item in pick_cell(rng, bank, category, level, PER_CELL, seen or {})]
    rng.shuffle(chosen)
    return chosen
