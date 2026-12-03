pipeline {
  agent any
  stages {
    stage('Автономные проверки') {
      steps { sh 'node test.mjs' }
    }
    stage('Сборка и интеграция с MongoDB') {
      steps { sh 'bash deploy/test-docker.sh' }
    }
  }
}
