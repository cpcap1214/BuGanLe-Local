// Run from the repository root: dart --packages=Mobile/.dart_tool/package_config.json Website/scripts/export-mobile-preferences.dart
// Mobile models remain the source of truth for web preference choices.
import 'dart:convert';
import 'dart:io';
import '../../Mobile/lib/domain/models/career_profile.dart';
import '../../Mobile/lib/domain/models/career_skill_catalog.dart';
import '../../Mobile/lib/domain/models/job_search_profile.dart';

void main(List<String> args) {
  final root = File.fromUri(Platform.script).parent.parent.parent.path;
  final source = File('$root/Mobile/lib/ui/features/onboarding/view_models/onboarding_view_model.dart').readAsStringSync();
  List<String> constants(String name) {
    final body = RegExp('const $name = \\[([\\s\\S]*?)\\];').firstMatch(source)!.group(1)!;
    return RegExp("'([^']*)'").allMatches(body).map((m) => m.group(1)!).toList();
  }
  final skillSource = File('$root/Mobile/lib/domain/models/career_skill_catalog.dart').readAsStringSync();
  final aliasesBody = RegExp(r'const _skillSearchAliases = <String, String>\{([\s\S]*?)\};').firstMatch(skillSource)!.group(1)!;
  final data = {
    'roles': featuredTargetRoles,
    'cities': constants('taiwanLocations'),
    'specialTitles': constants('specialCareerTitles'),
    'industries': constants('industrySuggestions'),
    'experience': [for (final e in ExperienceRange.values) {'value': e.databaseValue, 'label': e.label}],
    'workModes': [for (final e in PreferredWorkMode.values) {'value': e.databaseValue, 'label': e.label}],
    'skillCategories': [for (final c in careerSkillCategories) {'label': c.label, 'skills': c.skills}],
    'roleSkills': targetRoleSkillSuggestions,
    'skillAliases': {for (final m in RegExp("'([^']*)': '([^']*)'").allMatches(aliasesBody)) m.group(1)!: m.group(2)!},
    'questions': [for (final q in SearchQuestion.values) {'key': q.key, 'label': q.label, 'kind': q.kind.name, 'options': [for (final o in q.options) {'value': o.value, 'label': o.label}]}],
  };
  final file = File('$root/Website/lib/career/mobile-preferences.json');
  if (args.contains('--check')) {
    if (jsonEncode(jsonDecode(file.readAsStringSync())) != jsonEncode(data)) {
      stderr.writeln('Mobile preference catalog changed. Regenerate the web catalog.');
      exitCode = 1;
    }
  } else {
    file.writeAsStringSync('${const JsonEncoder.withIndent('  ').convert(data)}\n');
  }
}
