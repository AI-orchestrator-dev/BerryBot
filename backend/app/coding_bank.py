"""Coding problems and their tests. tests/test_banks.py solves every problem and
checks each expected output, so change the tests there when you change one here."""

PROBLEMS = [
    {"id": "two-sum", "title": "Two Sum", "difficulty": "Easy", "description": "Return indices of two numbers that add to a target.", "input_format": "First line: space-separated integers. Second line: target integer.", "output_format": "Two zero-based indices separated by a space.", "constraints": "Exactly one valid pair", "examples": [{"input": "2 7 11 15\n9", "output": "0 1"}]},
    {"id": "count-vowels", "title": "Count Vowels", "difficulty": "Easy", "description": "Count the vowels (a, e, i, o, u) in a line of text, in capital or small letters.", "input_format": "One line of text.", "output_format": "The number of vowels as an integer.", "constraints": "Up to 10000 characters", "examples": [{"input": "Hello World", "output": "3"}]},
    {"id": "palindrome-check", "title": "Palindrome Check", "difficulty": "Easy", "description": "Decide whether a line reads the same in both directions, looking only at letters and digits and ignoring capitals.", "input_format": "One line of text.", "output_format": "yes or no", "constraints": "Up to 10000 characters", "examples": [{"input": "Never odd or even", "output": "yes"}]},
    {"id": "second-largest", "title": "Second Largest", "difficulty": "Easy", "description": "Find the second largest different value in a list of numbers.", "input_format": "Space-separated integers.", "output_format": "The second largest value, or none if there is only one different value.", "constraints": "1 to 10000 numbers", "examples": [{"input": "4 9 9 7", "output": "7"}]},
    {"id": "group-anagrams", "title": "Group Anagrams", "difficulty": "Medium", "description": "Group strings that contain the same letters.", "input_format": "One lowercase word per line until end of input.", "output_format": "Print each group on its own line, with words and groups sorted alphabetically.", "constraints": "Lowercase strings", "examples": [{"input": "eat\ntea\ntan\nate\nnat\nbat", "output": "ate eat tea\nbat\nnat tan"}]},
    {"id": "merge-intervals", "title": "Merge Intervals", "difficulty": "Medium", "description": "Merge all time ranges that overlap or touch.", "input_format": "One range per line: start and end, separated by a space.", "output_format": "The merged ranges, one per line, sorted by start.", "constraints": "Up to 10000 ranges, start is never after end", "examples": [{"input": "1 3\n2 6\n8 10", "output": "1 6\n8 10"}]},
    {"id": "unique-substring", "title": "Longest Run Without Repeats", "difficulty": "Medium", "description": "Find the length of the longest stretch of characters in which no character appears twice.", "input_format": "One line without spaces.", "output_format": "The length as an integer.", "constraints": "Up to 50000 characters", "examples": [{"input": "abcabcbb", "output": "3"}]},
    {"id": "top-words", "title": "Most Frequent Words", "difficulty": "Medium", "description": "Find the k most frequent words. Where counts are equal, the word that comes first in the alphabet goes first.", "input_format": "First line: k. Second line: lowercase words separated by spaces.", "output_format": "k words, one per line.", "constraints": "k is never more than the number of different words", "examples": [{"input": "2\nred blue red green blue red", "output": "red\nblue"}]},
    {"id": "longest-valid-parentheses", "title": "Longest Valid Parentheses", "difficulty": "Hard", "description": "Find the longest valid balanced parentheses substring.", "input_format": "A string containing ( and ).", "output_format": "The maximum length as an integer.", "constraints": "Length up to 30000", "examples": [{"input": ")(()())", "output": "6"}]},
    {"id": "edit-distance", "title": "Edit Distance", "difficulty": "Hard", "description": "Find the fewest single-letter changes (insert, delete or replace) that turn the first word into the second.", "input_format": "Two lowercase words on separate lines.", "output_format": "The number of changes as an integer.", "constraints": "Words of 1 to 500 letters", "examples": [{"input": "kitten\nsitting", "output": "3"}]},
    {"id": "trapped-rain", "title": "Trapped Rain", "difficulty": "Hard", "description": "Each number is the height of a wall one unit wide. Work out how many units of rain stay between the walls.", "input_format": "Space-separated heights.", "output_format": "The units of water as an integer.", "constraints": "1 to 20000 walls", "examples": [{"input": "0 1 0 2 1 0 1 3 2 1 2 1", "output": "6"}]},
    {"id": "coin-change", "title": "Fewest Coins", "difficulty": "Hard", "description": "Find the fewest coins that make an exact amount. Each coin value can be used any number of times.", "input_format": "First line: coin values. Second line: the amount.", "output_format": "The number of coins, or -1 if it cannot be done.", "constraints": "Amount from 0 to 10000", "examples": [{"input": "1 5 12\n15", "output": "3"}]},
]


def cases(visible, hidden):
    make = lambda items: [{"id": name, "input": given, "expected_output": out} for name, given, out in items]  # noqa: E731
    return {"visible_test_cases": make(visible), "hidden_test_cases": make(hidden)}


TEST_CASES = {
    "two-sum": cases([("sample", "2 7 11 15\n9\n", "0 1\n"), ("non-adjacent", "3 2 4\n6\n", "1 2\n")],
                     [("negative-values", "-3 4 3 90\n0\n", "0 2\n"), ("later-pair", "1 5 8 14\n13\n", "1 2\n")]),
    "count-vowels": cases([("sample", "Hello World\n", "3\n"), ("capitals", "AEIOU xyz\n", "5\n")],
                          [("none", "rhythm\n", "0\n"), ("sentence", "Practice makes progress.\n", "7\n")]),
    "palindrome-check": cases([("sample", "Never odd or even\n", "yes\n"), ("not-one", "Interview\n", "no\n")],
                              [("punctuation", "A man, a plan, a canal: Panama!\n", "yes\n"), ("digits", "12 3 22\n", "no\n")]),
    "second-largest": cases([("sample", "4 9 9 7\n", "7\n"), ("negatives", "-5 -2 -9\n", "-5\n")],
                            [("all-equal", "3 3 3\n", "none\n"), ("two-values", "10 20\n", "10\n")]),
    "group-anagrams": cases([("sample", "eat\ntea\ntan\nate\nnat\nbat\n", "ate eat tea\nbat\nnat tan\n"), ("single-group", "abc\nbca\ncab\n", "abc bca cab\n")],
                            [("separate-groups", "ab\nba\ncd\ndc\n", "ab ba\ncd dc\n"), ("single-word", "listen\n", "listen\n")]),
    "merge-intervals": cases([("sample", "1 3\n2 6\n8 10\n", "1 6\n8 10\n"), ("touching", "4 5\n1 4\n", "1 5\n")],
                             [("inside", "1 10\n2 3\n4 8\n", "1 10\n"), ("apart", "9 11\n1 2\n5 6\n", "1 2\n5 6\n9 11\n")]),
    "unique-substring": cases([("sample", "abcabcbb\n", "3\n"), ("one-letter", "bbbbb\n", "1\n")],
                              [("later", "pwwkew\n", "3\n"), ("jump-back", "abba\n", "2\n")]),
    "top-words": cases([("sample", "2\nred blue red green blue red\n", "red\nblue\n"), ("tie", "2\npear apple fig\n", "apple\nfig\n")],
                       [("one", "1\ngo stop go\n", "go\n"), ("all", "3\nb a c b a b\n", "b\na\nc\n")]),
    "longest-valid-parentheses": cases([("sample", ")(()())\n", "6\n"), ("unmatched-open", "(()\n", "2\n")],
                                       [("unmatched-close", "())\n", "2\n"), ("empty", "\n", "0\n")]),
    "edit-distance": cases([("sample", "kitten\nsitting\n", "3\n"), ("same", "code\ncode\n", "0\n")],
                           [("longer", "intention\nexecution\n", "5\n"), ("grow", "a\nabcd\n", "3\n")]),
    "trapped-rain": cases([("sample", "0 1 0 2 1 0 1 3 2 1 2 1\n", "6\n"), ("bowl", "4 2 0 3 2 5\n", "9\n")],
                          [("slope", "1 2 3 4\n", "0\n"), ("single", "7\n", "0\n")]),
    "coin-change": cases([("sample", "1 5 12\n15\n", "3\n"), ("impossible", "4 6\n7\n", "-1\n")],
                         [("zero", "2 5\n0\n", "0\n"), ("many", "1 2 5\n98\n", "21\n")]),
}


def pick_problems(rng, seen):
    """One easy, one medium and one hard problem, new to the candidate if possible.

    `seen` maps a problem id to the number of the attempt it last appeared in.
    """
    chosen = []
    for level in ("Easy", "Medium", "Hard"):
        pool = [item for item in PROBLEMS if item["difficulty"] == level]
        rng.shuffle(pool)
        chosen.append(min(pool, key=lambda item: seen.get(item["id"], 0)))
    return [{**item, **TEST_CASES[item["id"]]} for item in chosen]
