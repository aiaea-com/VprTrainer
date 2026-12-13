using System.Text.Json;
using System.Text.Json.Nodes;
using NUnit.Framework;
using VprTrainer.Data;

namespace VprTrainer.Tests;

public class SectionAssessmentTests
{
    static string Samples => Path.GetFullPath(Path.Combine(TestContext.CurrentContext.TestDirectory,
        "../../../../../../data/samples/russian/variant-1"));
    static readonly int[][] Indices = [[1,2,3,4], [2], [1], [1,2,3], [1], [2], [1], [3], [1,3], [1,3], [1], [1]];
    static JsonElement Value(object value) => JsonSerializer.SerializeToElement(value);
    static SectionAnswer Answer(int section, object value, string? part = null, string aspect = "value") => new(new(section, part, aspect), Value(value));
    static JsonObject Rubric(AnswerPath path) => new() {
        ["path"] = path.ToJson(), ["maximum"] = "1",
        ["awards"] = new JsonArray(new JsonObject { ["when"] = "matched", ["credit"] = "1" }),
        ["otherwise"] = "Ответ неверен."
    };
    static JsonObject Scoring(JsonArray checks) => new() {
        ["maximum"] = "1", ["checks"] = checks,
        ["thresholds"] = JsonNode.Parse("""[{"at":"0.7","points":"0.5"},{"at":"0.9","points":"1"}]""")
    };
    // Test-only explicit rubric attachment. Samples/reference originals are never migrated by tests.
    static JsonObject Sample(int number, string? name = null)
    {
        var task = JsonNode.Parse(File.ReadAllText(Path.Combine(Samples, name ?? $"task-{number}.json")))!.AsObject();
        var checks = new JsonArray();
        foreach (var index in Indices[number - 1])
        {
            var section = task["sections"]![index]!;
            if (section["type"]!.GetValue<string>() == "multipart")
                foreach (var part in section["parts"]!.AsArray()) checks.Add(Rubric(new(index, part!["key"]!.GetValue<string>(), "value")));
            else checks.Add(Rubric(new(index, null, number == 1 ? "accent" : "value")));
        }
        task["scoring"] = Scoring(checks);
        return task;
    }
    static AssessedSectionTask Admit(JsonObject task) => SectionAssessment.AdmitTask(task.ToJsonString());
    static JsonObject Single(string kind = "word", JsonNode? validation = null) => new() {
        ["id"] = "task-1", ["number"] = 1,
        ["sections"] = new JsonArray(new JsonObject { ["type"] = kind, ["validation"] = validation ?? new JsonArray("верно") }),
        ["scoring"] = Scoring(new JsonArray(Rubric(new(0, null, "value"))))
    };
    static SectionVariantResult Evaluate(JsonObject task, params SectionAnswer[] answers)
    {
        var definition = Admit(task);
        return SectionAssessment.Evaluate([definition], [new(definition.Id, answers)]);
    }

    [Test]
    public void EveryAuthoredSampleAdmitsWithExplicitRubricAndNoPublishedAnswers()
    {
        var count = 0;
        foreach (var name in Directory.GetFiles(Samples, "*.json"))
        {
            var number = JsonNode.Parse(File.ReadAllText(name))!["number"]!.GetValue<int>();
            var definition = Admit(Sample(number, Path.GetFileName(name)));
            var projection = definition.Presentation().ToJsonString();
            Assert.That(projection, Does.Not.Contain("\"validation\"").And.Not.Contain("\"scoring\"").And.Not.Contain("\"when\"").And.Not.Contain("\"then\""));
            Assert.That(definition.DefinitionRevision, Does.Match("^[a-f0-9]{64}$"));
            count++;
        }
        Assert.That(count, Is.EqualTo(17));
    }

    [TestCase("верно", "1")]
    [TestCase("Верно", "1")]
    [TestCase(" верно ", "0")]
    [TestCase("неверно", "0")]
    [TestCase("", "0")]
    [TestCase(" \t ", "0")]
    public void WordMatchesOnlyOneExplicitAlternative(string input, string earned)
    {
        var result = Evaluate(Single(), Answer(0, input));
        Assert.That(result.Earned, Is.EqualTo(earned));
        Assert.That(result.Tasks[0].Checks[0].InputState, Is.EqualTo(string.IsNullOrWhiteSpace(input) ? "missing" : "present"));
    }

    [TestCase("обмёл", "1")]
    [TestCase("обмел", "1")]
    [TestCase("Обмёл", "1")]
    [TestCase("обмёл, обмел", "0")]
    public void StringIgnoresCaseButKeepsExplicitYoAlternatives(string input, string expected) =>
        Assert.That(Evaluate(Single("string", new JsonArray("обмёл", "обмел")), Answer(0, input)).Earned, Is.EqualTo(expected));

    [TestCase("задних   лапах; крепкий хвост", "1", 0, "present")]
    [TestCase(",,;;,;. ; крепкий\tхвост ;; задних лапах;", "1", 0, "present")]
    [TestCase("крепкий хвост; задних лапах; крепкий хвост; задних лапах", "0.9", 1, "present")]
    [TestCase("крепкий хвост; крепкий хвост; лишнее", "0", 1, "present")]
    [TestCase("крепкий хвост", "0", 0, "present")]
    [TestCase("Крепкий хвост; задних лапах", "1", 0, "present")]
    [TestCase("Крепкий хвост; задних лапах; КРЕПКИЙ ХВОСТ", "0.9", 1, "present")]
    [TestCase("крепкий хвост.; задних лапах", "0", 0, "present")]
    [TestCase(",,;;. ; . . ;", "0", 0, "missing")]
    public void CollectionsAreUnorderedNormalizedSetsWithOnePostThresholdDeduction(string input, string earned, int deductions, string state)
    {
        var result = Evaluate(Single("string-collection", new JsonArray("крепкий хвост", "задних лапах")), Answer(0, input));
        Assert.Multiple(() => {
            Assert.That(result.Earned, Is.EqualTo(earned));
            Assert.That(result.Tasks[0].Deductions.Count, Is.EqualTo(deductions));
            Assert.That(result.Tasks[0].Checks[0].InputState, Is.EqualTo(state));
            if (earned == "0.9") Assert.That(result.Tasks[0].BaseAward, Is.EqualTo("1"));
        });
    }

    [TestCase("word")]
    [TestCase("string")]
    [TestCase("text-input")]
    public void TextAnswersIgnoreCaseButNotYoOrSpelling(string kind)
    {
        var task = Single(kind, kind == "text-input" ? new JsonObject { ["value"] = new JsonArray("обмёл") } : new JsonArray("обмёл"));
        Assert.That(Evaluate(task, Answer(0, "ОБМЁЛ")).Earned, Is.EqualTo("1"));
        Assert.That(Evaluate(task, Answer(0, "обмел")).Earned, Is.EqualTo("0"));
        Assert.That(Evaluate(task, Answer(0, "обмёлл")).Earned, Is.EqualTo("0"));
    }

    [Test]
    public void GrammarWordIgnoresCaseButStructuralSelectionKeysDoNot()
    {
        var answers = new[] { Answer(1, "ЯЩЕРИЦА; ПОЛЕ; БОЯ"), Answer(3, "ЯЩЕРИЦА", "word"),
            Answer(3, "feminine", "gender"), Answer(3, "first", "declension"),
            Answer(3, "singular", "number"), Answer(3, "nominative", "case") };
        Assert.That(Evaluate(Sample(9), answers).Earned, Is.EqualTo("1"));
        Assert.Throws<SectionWorkException>(() => Evaluate(Sample(9), Answer(3, "FEMININE", "gender")));
        var task = Sample(9);
        var branch = task["sections"]![3]!["validation"]![0]!.DeepClone();
        branch["when"]!["word"] = "ЯЩЕРИЦА";
        task["sections"]![3]!["validation"]!.AsArray().Add(branch);
        Assert.Throws<SectionDefinitionException>(() => Admit(task));
        Assert.Throws<SectionDefinitionException>(() => Admit(Single("string-collection", new JsonArray("слово", "СЛОВО"))));
    }

    [Test]
    public void ExplicitPartialAwardsIgnoreCaseAndRejectOverlappingCaseVariants()
    {
        var task = Single();
        var awards = task["scoring"]!["checks"]![0]!["awards"]!.AsArray();
        awards.Add(JsonNode.Parse("""{"when":{"value":"почти"},"credit":"0.9","explanation":"Уточни ответ."}"""));
        Assert.That(Evaluate(task, Answer(0, "ПОЧТИ")).Earned, Is.EqualTo("1"));
        awards.Add(JsonNode.Parse("""{"when":{"value":"Почти"},"credit":"0.8","explanation":"Повтор."}"""));
        Assert.Throws<SectionDefinitionException>(() => Admit(task));
    }

    [TestCase(9, "ящерица", "feminine", "first", "singular", "nominative")]
    [TestCase(9, "поле", "neuter", "second", "singular", "accusative")]
    [TestCase(9, "боя", "masculine", "second", "singular", "genitive")]
    [TestCase(10, "крепкий", "masculine", "", "singular", "accusative")]
    [TestCase(10, "задних", "none", "", "plural", "prepositional")]
    public void EveryGrammarBranchGrantsIndependentCredit(int number, string word, string gender, string declension, string count, string @case)
    {
        var answers = new List<SectionAnswer> {
            Answer(1, number == 9 ? "боя; ящерица; поле" : "задних лапах; крепкий хвост"),
            Answer(3, word, "word"), Answer(3, gender, "gender"), Answer(3, count, "number"), Answer(3, @case, "case")
        };
        if (number == 9) answers.Add(Answer(3, declension, "declension"));
        var result = Evaluate(Sample(number), answers.ToArray());
        Assert.That(result.Earned, Is.EqualTo("1"));
        Assert.That(result.Tasks[0].Checks.All(c => c.Earned == "1"), Is.True);
        Assert.That(result.Tasks[0].Checks.All(c => c.Diagnostics.Count == 0), Is.True);
    }

    [TestCase("чужое")]
    [TestCase("")]
    public void InvalidOrMissingAnalysisWordBlocksAllDependentCreditWithoutRemovingMaxima(string word)
    {
        var result = Evaluate(Sample(9), Answer(1, "ящерица; поле; боя"), Answer(3, word, "word"),
            Answer(3, "feminine", "gender"), Answer(3, "first", "declension"), Answer(3, "singular", "number"), Answer(3, "nominative", "case"));
        var checks = result.Tasks[0].Checks;
        Assert.That(checks.Count, Is.EqualTo(6));
        Assert.That(checks.Where(c => c.InputState == "blocked").Count(), Is.EqualTo(4));
        Assert.That(checks.All(c => c.Maximum == "1"), Is.True);
        Assert.That(checks.Skip(2).All(c => c.Earned == "0" && c.Diagnostics[0].Code == "dependency"), Is.True);
        Assert.That(result.Earned, Is.EqualTo("0"));
    }

    [Test]
    public void MissingWorkIsAnAssessmentNotMalformedAndDoesNotLeakKeys()
    {
        var task = Admit(Sample(9));
        var result = SectionAssessment.Evaluate([task], []);
        Assert.That(result.Mark, Is.EqualTo(1));
        Assert.That(result.Tasks[0].Checks.Count, Is.EqualTo(6));
        Assert.That(result.Tasks[0].Checks.All(c => c.Earned == "0"), Is.True);
        Assert.That(JsonSerializer.Serialize(result), Does.Not.Contain("ящерица"));
    }

    [Test]
    public void FullAwardKeepsUnderlyingDiagnosticsAndSemanticAttentionStatus()
    {
        var task = Single();
        task["scoring"]!["checks"]![0]!["awards"]!.AsArray().Add(JsonNode.Parse("""{"when":{"value":"почти"},"credit":"0.9","explanation":"Не хватает уточнения."}"""));
        var result = Evaluate(task, Answer(0, "почти"));
        Assert.That(result.Earned, Is.EqualTo("1"));
        Assert.That(result.Tasks[0].Status, Is.EqualTo("attention"));
        Assert.That(result.Tasks[0].Checks[0].Status, Is.EqualTo("partial"));
        Assert.That(result.Tasks[0].Checks[0].Diagnostics[0].Code, Is.EqualTo("partial"));
    }

    [TestCase("0.699999", "0")]
    [TestCase("0.7", "0.5")]
    [TestCase("0.899999", "0.5")]
    [TestCase("0.9", "1")]
    public void TaskThresholdsUseExactMillionthCrossProducts(string credit, string expected)
    {
        var task = Single();
        task["scoring"]!["checks"]![0]!["awards"]!.AsArray().Add(new JsonObject {
            ["when"] = new JsonObject { ["value"] = "часть" }, ["credit"] = credit, ["explanation"] = "Частичный ответ."
        });
        Assert.That(Evaluate(task, Answer(0, "часть")).Earned, Is.EqualTo(expected));
    }

    [TestCase(3, 2, "0")]
    [TestCase(4, 3, "0.5")]
    public void TwoThirdsHasNoExceptionWhileThreeQuartersQualifies(int count, int correct, string expected)
    {
        var task = Single(); var sections = task["sections"]!.AsArray(); var checks = task["scoring"]!["checks"]!.AsArray();
        for (var i = 1; i < count; i++) { sections.Add(sections[0]!.DeepClone()); checks.Add(Rubric(new(i, null, "value"))); }
        Assert.That(Evaluate(task, Enumerable.Range(0, correct).Select(i => Answer(i, "верно")).ToArray()).Earned, Is.EqualTo(expected));
    }

    [TestCase("0.499999", 1)]
    [TestCase("0.5", 2)]
    [TestCase("0.649999", 2)]
    [TestCase("0.65", 3)]
    [TestCase("0.799999", 3)]
    [TestCase("0.8", 4)]
    [TestCase("0.949999", 4)]
    [TestCase("0.95", 5)]
    public void VariantMarkUsesFinalTaskPointsAndExactEdges(string fraction, int mark)
    {
        var task = Single();
        task["scoring"]!["thresholds"] = new JsonArray(
            new JsonObject { ["at"] = "0", ["points"] = fraction }, new JsonObject { ["at"] = "1", ["points"] = "1" });
        Assert.That(Evaluate(task).Mark, Is.EqualTo(mark));
    }

    [Test]
    public void TwelveTaskMaximaAreNotFlattenedIntoTwentySixAnswerCredits()
    {
        var tasks = Enumerable.Range(1, 12).Select(i => Admit(Sample(i))).ToArray();
        var result = SectionAssessment.Evaluate(tasks, []);
        Assert.That(result.Maximum, Is.EqualTo("12"));
        Assert.That(result.Tasks.Sum(t => t.Checks.Count), Is.EqualTo(26));
    }

    [Test]
    public void SelectionIsUnorderedFullMembershipNotImplicitPartialCredit()
    {
        var task = Single("selection", JsonNode.Parse("""{"value":["a","b"]}"""));
        task["sections"]![0]!["options"] = JsonNode.Parse("""{"a":"А","b":"Б","c":"В"}""");
        Assert.That(Evaluate(task, Answer(0, new[] { "b", "a" })).Earned, Is.EqualTo("1"));
        Assert.That(Evaluate(task, Answer(0, new[] { "a" })).Earned, Is.EqualTo("0"));
        Assert.That(Evaluate(task, Answer(0, new[] { "a", "b", "c" })).Earned, Is.EqualTo("0"));
        Assert.That(Admit(task).Presentation()["sections"]![0]!["count"]!.GetValue<int>(), Is.EqualTo(2));
        Assert.Throws<SectionWorkException>(() => Evaluate(task, Answer(0, new[] { "a", "a" })));
        Assert.Throws<SectionWorkException>(() => Evaluate(task, Answer(0, new[] { "foreign" })));
        Assert.Throws<SectionWorkException>(() => Evaluate(task, Answer(0, "a")));
    }

    [Test]
    public void DuplicatesAreDeductedOncePerAnswerAndNeverRethresholded()
    {
        var task = Single("string-collection", new JsonArray("верно"));
        task["sections"]!.AsArray().Add(task["sections"]![0]!.DeepClone());
        task["scoring"]!["checks"]!.AsArray().Add(Rubric(new(1, null, "value")));
        var result = Evaluate(task, Answer(0, "верно, верно, верно"), Answer(1, "верно; верно"));
        Assert.That(result.Tasks[0].BaseAward, Is.EqualTo("1"));
        Assert.That(result.Tasks[0].Deductions.Count, Is.EqualTo(2));
        Assert.That(result.Earned, Is.EqualTo("0.8"));
        Assert.That(result.Tasks[0].Status, Is.EqualTo("partial"));
        Assert.That(result.Tasks[0].Checks.All(c => c.Status == "attention"), Is.True);
    }

    [Test]
    public void SemanticStatusUsesEachLevelsOwnMaximum()
    {
        var task = Single();
        task["scoring"]!["checks"]![0]!["awards"]!.AsArray().Add(JsonNode.Parse("""{"when":{"value":"часть"},"credit":"0.49","explanation":"Ошибка в ответе."}"""));
        var result = Evaluate(task, Answer(0, "часть"));
        Assert.That(result.Tasks[0].Checks[0].Status, Is.EqualTo("incorrect"));
        Assert.That(result.Tasks[0].Status, Is.EqualTo("incorrect"));
    }

    [Test]
    public void ProjectionDoesNotDeleteReservedLookingOptionKeys()
    {
        var task = Single("selection", JsonNode.Parse("""{"value":"validation"}"""));
        task["sections"]![0]!["options"] = JsonNode.Parse("""{"validation":"Первое","scoring":"Второе","type":"Третье"}""");
        var options = Admit(task).Presentation()["sections"]![0]!["options"]!.AsObject();
        Assert.That(options.Count, Is.EqualTo(3));
        Assert.That(options["validation"]!.GetValue<string>(), Is.EqualTo("Первое"));
    }

    [Test]
    public void PostThresholdDeductionCanMakeHalfAwardRedWithoutReapplyingLadder()
    {
        var task = Single("string-collection", new JsonArray("верно"));
        task["sections"]!.AsArray().Add(JsonNode.Parse("""{"type":"word","validation":["да"]}"""));
        task["scoring"]!["checks"]!.AsArray().Add(Rubric(new(1, null, "value")));
        task["scoring"]!["checks"]![0]!["maximum"] = "3";
        task["scoring"]!["checks"]![0]!["awards"]![0]!["credit"] = "3";
        var result = Evaluate(task, Answer(0, "верно, верно"));
        Assert.That(result.Tasks[0].BaseAward, Is.EqualTo("0.5"));
        Assert.That(result.Earned, Is.EqualTo("0.4"));
        Assert.That(result.Tasks[0].Status, Is.EqualTo("incorrect"));
    }

    [Test]
    public void ExactUtf8TextBoundaryDoesNotDependOnCharacterCount()
    {
        var task = Single("word", new JsonArray(new string('я', 2048)));
        Assert.That(Evaluate(task, Answer(0, new string('я', 2048))).Earned, Is.EqualTo("1"));
        Assert.Throws<SectionWorkException>(() => Evaluate(task, Answer(0, new string('я', 2049))));
    }

    [Test]
    public void NoiseOnlyExpectedCollectionAndDuplicateJsonKeysAreInvalid()
    {
        Assert.Throws<SectionDefinitionException>(() => Admit(Single("string-collection", new JsonArray(". ."))));
        Assert.Throws<SectionDefinitionException>(() => SectionAssessment.AdmitTask(Single().ToJsonString().Replace("\"number\":1", "\"number\":1,\"number\":1")));
    }

    [Test]
    public void AccentsAreVowelOnlyAndUseGraphemePositions()
    {
        var task = Sample(1);
        Assert.That(Evaluate(task, Answer(1, 11, aspect: "accent"), Answer(2, 8, aspect: "accent"),
            Answer(3, 6, aspect: "accent"), Answer(4, 8, aspect: "accent")).Earned, Is.EqualTo("1"));
        Assert.Throws<SectionWorkException>(() => Evaluate(task, Answer(1, 1, aspect: "accent")));
        task["sections"]![1]!["text"] = "мо\u0301ре";
        task["sections"]![1]!["validation"]!["accent"] = 2;
        Assert.That(Evaluate(task, Answer(1, 2, aspect: "accent")).Tasks[0].Checks[0].Earned, Is.EqualTo("1"));
    }

    [Test]
    public void RevisionAndProjectionAreStableAndIsolatedFromCallers()
    {
        var task = Single(); var first = Admit(task);
        var reordered = new JsonObject(task.Reverse().Select(p => KeyValuePair.Create(p.Key, p.Value?.DeepClone())));
        Assert.That(Admit(reordered).DefinitionRevision, Is.EqualTo(first.DefinitionRevision));
        task["sections"]![0]!["validation"]![0] = "другое";
        Assert.That(Admit(task).DefinitionRevision, Is.Not.EqualTo(first.DefinitionRevision));
        var publicCopy = first.Presentation(); publicCopy["sections"]![0]!["label"] = "изменено";
        Assert.That(first.Presentation().ToJsonString(), Does.Not.Contain("изменено"));
        Assert.That(SectionAssessment.Evaluate([first], [new(first.Id, [Answer(0, "верно")])]).Earned, Is.EqualTo("1"));
    }

    [TestCase("0.0")]
    [TestCase("01")]
    [TestCase("1e0")]
    [TestCase("-1")]
    [TestCase("0.0000001")]
    [TestCase("1000001")]
    public void NoncanonicalOrOutOfBoundsQuantitiesFailAdmission(string value)
    {
        var task = Single(); task["scoring"]!["maximum"] = value;
        Assert.Throws<SectionDefinitionException>(() => Admit(task));
    }

    [TestCase("unknown-field")]
    [TestCase("no-grant")]
    [TestCase("duplicate-path")]
    [TestCase("missing-path")]
    [TestCase("foreign-path")]
    [TestCase("overlap")]
    [TestCase("duplicate-expected")]
    [TestCase("empty-expected")]
    public void InvalidRulesNeverProduceAnAssessment(string fault)
    {
        var task = Single(); var check = task["scoring"]!["checks"]![0]!;
        switch (fault)
        {
            case "unknown-field": task["extra"] = true; break;
            case "no-grant": check["awards"] = new JsonArray(); break;
            case "duplicate-path": task["scoring"]!["checks"]!.AsArray().Add(check.DeepClone()); break;
            case "missing-path": task["scoring"]!["checks"] = new JsonArray(); break;
            case "foreign-path": check["path"]![0] = 8; break;
            case "overlap": check["awards"]!.AsArray().Add(JsonNode.Parse("""{"when":{"value":"верно"},"credit":"0.5","explanation":"Ошибка."}""")); break;
            case "duplicate-expected": task["sections"]![0]!["validation"] = new JsonArray("верно", "верно"); break;
            case "empty-expected": task["sections"]![0]!["validation"] = new JsonArray(); break;
        }
        Assert.Throws<SectionDefinitionException>(() => Admit(task));
    }

    [TestCase("uncovered")]
    [TestCase("contradictory")]
    [TestCase("foreign-consequence")]
    public void ConditionalRulesRequireExactlyOneCompleteBranchPerAllowedWord(string fault)
    {
        var task = Sample(9); var rows = task["sections"]![3]!["validation"]!.AsArray();
        if (fault == "uncovered") rows.RemoveAt(0);
        else if (fault == "contradictory") rows.Add(rows[0]!.DeepClone());
        else rows[0]!["then"]!["extra"] = "x";
        Assert.Throws<SectionDefinitionException>(() => Admit(task));
    }

    [TestCase("unknown-task")]
    [TestCase("unknown-path")]
    [TestCase("duplicate-task")]
    [TestCase("duplicate-path")]
    [TestCase("wrong-type")]
    [TestCase("oversized-text")]
    public void MalformedWorkIsNotAnOrdinaryWrongAnswer(string fault)
    {
        var task = Admit(Single()); var answer = Answer(0, "верно");
        SectionTaskWork[] work = [new(task.Id, [answer])];
        switch (fault)
        {
            case "unknown-task": work = [new("absent", [answer])]; break;
            case "unknown-path": work = [new(task.Id, [Answer(2, "верно")])]; break;
            case "duplicate-task": work = [work[0], work[0]]; break;
            case "duplicate-path": work = [new(task.Id, [answer, answer])]; break;
            case "wrong-type": work = [new(task.Id, [Answer(0, 42)])]; break;
            case "oversized-text": work = [new(task.Id, [Answer(0, new string('я', 2049))])]; break;
        }
        Assert.Throws<SectionWorkException>(() => SectionAssessment.Evaluate([task], work));
    }
}
