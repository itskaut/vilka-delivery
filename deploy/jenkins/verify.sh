#!/usr/bin/env bash
set -euo pipefail
export VILKA_SOURCE="$PWD"
: "${RUNNER_TEMP:?}"
export JENKINS_HOME="$RUNNER_TEMP/vilka-jenkins"
mkdir -p "$JENKINS_HOME"/{plugins,init.groovy.d,workspace/vilka}
cp deploy/jenkins/init.groovy "$JENKINS_HOME/init.groovy.d/"
git archive HEAD | tar -x -C "$JENKINS_HOME/workspace/vilka"

curl -fsSL --retry 3 https://get.jenkins.io/war-stable/latest/jenkins.war -o "$JENKINS_HOME/jenkins.war"
curl -fsSL --retry 3 https://github.com/jenkinsci/plugin-installation-manager-tool/releases/download/2.13.2/jenkins-plugin-manager-2.13.2.jar -o "$JENKINS_HOME/plugins.jar"
java -jar "$JENKINS_HOME/plugins.jar" --war "$JENKINS_HOME/jenkins.war" --plugin-download-directory "$JENKINS_HOME/plugins" --plugins workflow-aggregator pipeline-model-definition
java -Djenkins.install.runSetupWizard=false -jar "$JENKINS_HOME/jenkins.war" --httpListenAddress=127.0.0.1 --httpPort=18080 > "$JENKINS_HOME/controller.log" 2>&1 &
jenkins_pid=$!
trap 'kill "$jenkins_pid" 2>/dev/null || true' EXIT
for ((i=0;i<132;i++)); do
  [[ ! -s "$JENKINS_HOME/vilka-result" ]] || break
  kill -0 "$jenkins_pid" 2>/dev/null || break
  sleep 5
done
if [[ -f "$JENKINS_HOME/jobs/vilka/builds/1/log" ]]; then
  cat "$JENKINS_HOME/jobs/vilka/builds/1/log"
else
  tail -n 100 "$JENKINS_HOME/controller.log"
fi
test -s "$JENKINS_HOME/vilka-result"
[[ "$(cat "$JENKINS_HOME/vilka-result")" == SUCCESS ]]
echo 'Jenkins Pipeline: SUCCESS'
