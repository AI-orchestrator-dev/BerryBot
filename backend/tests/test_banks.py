"""Every question a candidate can meet is well formed, and every coding answer is right."""
import random
import re
from collections import Counter

from app.aptitude_bank import CATEGORIES, GENERATORS, LEVELS, VERBAL_BANK, build_round
from app.assessments import APTITUDE_BANK
from app.coding_bank import PROBLEMS, TEST_CASES, pick_problems
from app.resume import ROLE_SKILLS
from app.role_bank import BEHAVIOURAL, INTERVIEW, QUIZ, SKILL_LABELS, interview_prompts


def two_sum(text):
    numbers, target = text.splitlines()
    numbers = [int(n) for n in numbers.split()]
    pairs = [f"{i} {j}" for i in range(len(numbers)) for j in range(i + 1, len(numbers)) if numbers[i] + numbers[j] == int(target)]
    assert len(pairs) == 1  # one right answer only
    return pairs[0]


def palindrome(text):
    kept = [c.lower() for c in text if c.isalnum()]
    return "yes" if kept == kept[::-1] else "no"


def second(text):
    values = sorted({int(n) for n in text.split()})
    return str(values[-2]) if len(values) > 1 else "none"


def anagrams(text):
    groups = {}
    for word in text.split():
        groups.setdefault("".join(sorted(word)), []).append(word)
    return "\n".join(sorted(" ".join(sorted(group)) for group in groups.values()))


def merge(text):
    out = []
    for start, end in sorted(tuple(map(int, line.split())) for line in text.splitlines()):
        if out and start <= out[-1][1]:
            out[-1][1] = max(out[-1][1], end)
        else:
            out.append([start, end])
    return "\n".join(f"{a} {b}" for a, b in out)


def substring(text):
    s = text.strip()
    return str(max(j - i for i in range(len(s)) for j in range(i + 1, len(s) + 1) if len(set(s[i:j])) == j - i))


def top(text):
    count, words = text.splitlines()
    ranked = sorted(Counter(words.split()).items(), key=lambda item: (-item[1], item[0]))
    return "\n".join(word for word, _ in ranked[:int(count)])


def parentheses(text):
    s, best = text.strip(), 0
    for i in range(len(s)):
        depth = 0
        for j in range(i, len(s)):
            depth += 1 if s[j] == "(" else -1
            if depth < 0:
                break
            if depth == 0:
                best = max(best, j - i + 1)
    return str(best)


def edits(text):
    a, b = text.split()
    row = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        last, row = row, [i]
        for j, y in enumerate(b, 1):
            row.append(min(last[j] + 1, row[-1] + 1, last[j - 1] + (x != y)))
    return str(row[-1])


def rain(text):
    h = [int(n) for n in text.split()]
    return str(sum(min(max(h[:i + 1]), max(h[i:])) - h[i] for i in range(len(h))))


def coins(text):
    values, amount = text.splitlines()
    best = [0] + [10**9] * int(amount)
    for total in range(1, int(amount) + 1):
        best[total] = min([best[total - c] + 1 for c in map(int, values.split()) if c <= total] or [10**9])
    return str(best[-1] if best[-1] < 10**9 else -1)


SOLUTIONS = {
    "two-sum": two_sum, "count-vowels": lambda text: str(sum(c in "aeiou" for c in text.lower())), "palindrome-check": palindrome,
    "second-largest": second, "group-anagrams": anagrams, "merge-intervals": merge, "unique-substring": substring, "top-words": top,
    "longest-valid-parentheses": parentheses, "edit-distance": edits, "trapped-rain": rain, "coin-change": coins,
}


def test_every_coding_test_and_example_has_the_right_answer():
    assert set(SOLUTIONS) == set(TEST_CASES) == {item["id"] for item in PROBLEMS}
    for problem in PROBLEMS:
        solve, tests = SOLUTIONS[problem["id"]], TEST_CASES[problem["id"]]
        assert len(tests["visible_test_cases"]) == len(tests["hidden_test_cases"]) == 2
        for case in tests["visible_test_cases"] + tests["hidden_test_cases"]:
            assert solve(case["input"]).strip() == case["expected_output"].strip(), (problem["id"], case["id"])
        for example in problem["examples"]:
            assert solve(example["input"]).strip() == example["output"]
    inputs = [case["input"] for tests in TEST_CASES.values() for group in tests.values() for case in group]
    assert len(inputs) == len(set(inputs))


def test_coding_problems_rotate():
    seen, sets = {}, []
    for attempt in range(1, 5):
        chosen = [item["id"] for item in pick_problems(random.Random(attempt), seen)]
        seen.update({key: attempt for key in chosen})
        sets.append(chosen)
    assert len({key for chosen in sets for key in chosen}) == 12


def well_formed(item):
    texts = [option["text"] for option in item["options"]]
    assert len(set(texts)) == 4 and [option["key"] for option in item["options"]] == list("ABCD")
    assert item["answer"] in "ABCD" and item["prompt"] and item["explanation"]
    return texts["ABCD".index(item["answer"])]


def test_generated_questions_are_well_formed_and_agree_with_their_explanation():
    rng = random.Random(7)
    for (category, level), makers in GENERATORS.items():
        for maker in makers:
            for _ in range(200):
                item = maker(rng)
                right = well_formed(item)
                assert (item["category"], item["difficulty"]) == (category, level)
                # The explanation always arrives at the option marked as right.
                word = re.sub(r"[^\w ]", "", right.replace("Rs.", "")).split()[0].lower()
                assert word in re.sub(r"[^\w ]", "", item["explanation"]).lower().split() or word in item["explanation"].lower(), item


def test_ten_exams_in_a_row_bring_new_questions():
    seen, rng = {}, random.Random(3)
    for number in range(1, 11):
        chosen = build_round(APTITUDE_BANK, seen, rng)
        assert len({item["id"] for item in chosen}) == 30
        assert Counter((item["category"], item["difficulty"]) for item in chosen) == {(c, level): 2 for c in CATEGORIES for level in LEVELS}
        for item in chosen:
            well_formed(item)
        repeated = [item for item in chosen if item["id"] in seen]
        assert all(item["category"] == "Verbal Ability" for item in repeated)
        assert number > 5 or not repeated
        seen.update({item["id"]: number for item in chosen})


def test_every_role_has_enough_to_practise():
    prompts = [line[2] for line in QUIZ]
    assert len(prompts) == len(set(prompts))
    for skill, level, prompt, right, *wrong, why in QUIZ:
        assert skill in SKILL_LABELS and level in LEVELS and why
        assert len({right, *wrong}) == 4, prompt
    for role, skills in ROLE_SKILLS.items():
        assert sum(line[0] in skills for line in QUIZ) >= 16, role
        assert len(INTERVIEW[role]) == 8
        assert len(set(interview_prompts(role))) == 24
    assert interview_prompts("Nurse") == BEHAVIOURAL
    assert len({(line[1], line[2]) for line in VERBAL_BANK}) == 24
