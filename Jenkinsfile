pipeline {
  agent any
  stages {
    stage('Автономные проверки') {
      steps { sh 'node test.mjs' }
    }
    stage('Сборка и интеграция с MongoDB') {
      steps {
        sh 'docker compose -p delivery-ci-$BUILD_NUMBER -f compose.yaml -f deploy/ci.yaml up -d --build --wait --wait-timeout 240'
        sh 'docker compose -p delivery-ci-$BUILD_NUMBER -f compose.yaml -f deploy/ci.yaml run --rm -e TEST_URL=http://gateway:8080 gateway node test.mjs'
      }
    }
  }
  post {
    always { sh 'docker compose -p delivery-ci-$BUILD_NUMBER -f compose.yaml -f deploy/ci.yaml down -v' }
  }
}
